import { strict as assert } from "node:assert";
import { test } from "node:test";
import { ConflictError, decodeFields, encodeFields, type Db, type Doc, type QuerySpec, type Write } from "../src/firestore";
import { recordGift, HttpError, type GiftDeps } from "../src/gifts";
import { AuthError, b64urlEncode, verifyFirebaseIdToken } from "../src/jwt";
import { rebuildLeaderboards } from "../src/leaderboards";
import { solPriceAt } from "../src/price";
import { checkTransfer, GENESIS, SYSTEM_PROGRAM, verifyGiftTx, type ParsedTx, type Rpc } from "../src/solana";
import { applyGift } from "../src/shared/giftLedger";

// Addresses from the public Solana cookbook test phrase (no funds) + a made-up signature.
const GIVER_ADDR = "5vftMkHL72JaJG6ExQfGAsT2uGVHpRR7oTNUPMs68Y2N";
const RECV_ADDR = "GcXbfQ5yY3uxCyBNDPBbR5FjumHf89E7YHXuULfGDBBv";
const OTHER_ADDR = "7QPgyQwNLqnoSwHEuK8wKy2Y3Ani6EHoZRihTuWkwxbc";
const SIG = "5".repeat(87);
const SIG2 = "6".repeat(87);
const POST_TIME = Date.UTC(2026, 11, 2, 9, 0, 0);
const BLOCK_TIME = Math.floor(POST_TIME / 1000) + 3600; // an hour after the wish was posted
const NOW = BLOCK_TIME * 1000 + 60_000;

function tx(opts: Partial<{ sig: string; from: string; to: string; lamports: number; err: unknown; blockTime: number | null; program: string }> = {}): ParsedTx {
  return {
    slot: 123,
    blockTime: opts.blockTime === undefined ? BLOCK_TIME : opts.blockTime,
    meta: { err: opts.err ?? null },
    transaction: {
      signatures: [opts.sig ?? SIG],
      message: {
        instructions: [
          { programId: "ComputeBudget111111111111111111111111111111", parsed: undefined },
          { programId: opts.program ?? SYSTEM_PROGRAM, program: "system", parsed: { type: "transfer", info: { source: opts.from ?? GIVER_ADDR, destination: opts.to ?? RECV_ADDR, lamports: opts.lamports ?? 50_000_000 } } },
        ],
      },
    },
  };
}

function rpcWith(txs: Record<string, ParsedTx | null>, genesis = GENESIS.devnet): Rpc {
  return async (method, params) => {
    if (method === "getGenesisHash") return genesis;
    if (method === "getTransaction") {
      const p = params[1] as { commitment: string };
      assert.equal(p.commitment, "finalized", "only finalized transactions count");
      return txs[params[0] as string] ?? null;
    }
    throw new Error(`unexpected ${method}`);
  };
}

/** In-memory Firestore with the same contract as RestFirestore (incl. mustNotExist). */
class MemDb implements Db {
  docs = new Map<string, Doc>();
  commits = 0;
  async get(paths: string[]) {
    return new Map(paths.map((p) => [p, this.docs.has(p) ? structuredClone(this.docs.get(p)!) : null]));
  }
  async begin() {
    return "tx";
  }
  async commit(writes: Write[]) {
    for (const w of writes) if (w.mustNotExist && this.docs.has(w.path)) throw new ConflictError("exists");
    for (const w of writes) this.docs.set(w.path, w.merge ? { ...(this.docs.get(w.path) ?? {}), ...structuredClone(w.data) } : structuredClone(w.data));
    this.commits++;
  }
  async query(q: QuerySpec) {
    const prefix = q.parent ? `${q.parent}/${q.collection}/` : `${q.collection}/`;
    return [...this.docs.entries()]
      .filter(([p]) => p.startsWith(prefix) && !p.slice(prefix.length).includes("/"))
      .map(([p, data]) => ({ id: p.slice(prefix.length), data }))
      .sort((a, b) => Number(b.data[q.orderBy] ?? 0) - Number(a.data[q.orderBy] ?? 0))
      .slice(0, q.limit);
  }
}

function seed(): MemDb {
  const db = new MemDb();
  db.docs.set("users/giver1", { fullName: "Bola Giver", role: "giver", address: GIVER_ADDR, publicGiving: true, badges: [], rank: "seed", suspended: false });
  db.docs.set("users/giver2", { fullName: "Other Giver", role: "giver", address: OTHER_ADDR, publicGiving: false, badges: [], rank: "seed", suspended: false });
  db.docs.set("users/recv1", { fullName: "Amaka Receiver", role: "receiver", address: RECV_ADDR, badges: [], rank: "seed", suspended: false });
  db.docs.set("posts/postAAAAAAAAAA", { authorId: "recv1", status: "open", hidden: false, neededCents: 1500, raisedCents: 0, giverCount: 0, createdAt: new Date(POST_TIME) });
  return db;
}

const deps = (db: MemDb, txs: Record<string, ParsedTx | null>, extra: Partial<GiftDeps> = {}): GiftDeps => ({
  db,
  rpc: rpcWith(txs),
  cluster: "devnet",
  priceAt: async () => ({ usd: 200, source: "test" }),
  now: () => NOW,
  newId: (() => { let i = 0; return () => `n${++i}`; })(),
  ...extra,
});

test("checkTransfer: matching, failed, wrong recipient, not finalized", () => {
  const e = { signature: SIG, from: GIVER_ADDR, to: RECV_ADDR };
  assert.deepEqual(checkTransfer(tx(), e), { ok: true, lamports: 50_000_000n, blockTime: BLOCK_TIME, slot: 123 });
  assert.equal(checkTransfer(null, e).ok, false);
  assert.equal((checkTransfer(null, e) as { pending?: boolean }).pending, true);
  assert.equal((checkTransfer(tx({ err: { InstructionError: [0, "x"] } }), e) as { code: string }).code, "failed-tx");
  assert.equal((checkTransfer(tx({ to: OTHER_ADDR }), e) as { code: string }).code, "no-matching-transfer");
  assert.equal((checkTransfer(tx({ from: OTHER_ADDR }), e) as { code: string }).code, "no-matching-transfer");
  assert.equal((checkTransfer(tx({ program: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" }), e) as { code: string }).code, "no-matching-transfer");
  assert.equal((checkTransfer(tx({ sig: SIG2 }), e) as { code: string }).code, "signature-mismatch");
  assert.equal((checkTransfer(tx({ blockTime: null }), e) as { pending?: boolean }).pending, true);
});

test("verifyGiftTx refuses an RPC on the wrong cluster", async () => {
  const r = await verifyGiftTx(rpcWith({ [SIG]: tx() }, GENESIS["mainnet-beta"]), "devnet", { signature: SIG, from: GIVER_ADDR, to: RECV_ADDR });
  assert.deepEqual([r.ok, (r as { code: string }).code], [false, "wrong-cluster"]);
});

test("recordGift: records a verified gift once, values it at block-time price, updates totals, ranks and badges", async () => {
  const db = seed();
  let pricedAt = 0;
  const r = await recordGift(deps(db, { [SIG]: tx() }, { priceAt: async (t) => { pricedAt = t; return { usd: 200, source: "test" }; } }), "giver1", "postAAAAAAAAAA", SIG);
  assert.equal(pricedAt, BLOCK_TIME, "price looked up at the block time");
  assert.equal(r.status, "recorded");
  assert.equal(r.amountUsd, "10.00"); // 0.05 SOL * $200
  assert.equal(r.sol, "0.05");
  assert.deepEqual(r.newBadges, ["first-gift"]);
  assert.equal(r.rankUp, "spark"); // $10 crosses the Spark threshold
  const gift = db.docs.get(`gifts/${SIG}`)!;
  assert.equal(gift.cents, 1000);
  assert.equal(gift.lamports, "50000000");
  assert.equal(gift.from, GIVER_ADDR);
  assert.equal(gift.to, RECV_ADDR);
  assert.match(String(gift.explorerUrl), /cluster=devnet/);
  const post = db.docs.get("posts/postAAAAAAAAAA")!;
  assert.equal(post.raisedCents, 1000);
  assert.equal(post.giverCount, 1);
  assert.equal(post.status, "open");
  assert.equal(db.docs.get("giverStats/giver1")!.totalGivenCents, 1000);
  assert.deepEqual(db.docs.get("users/giver1")!.badges, ["first-gift"]);
  assert.equal(db.docs.get("users/giver1")!.rank, "spark");
  assert.ok([...db.docs.keys()].some((k) => k.startsWith("users/recv1/notifications/")), "receiver notified");
  assert.ok(db.docs.get(`posts/postAAAAAAAAAA/gives/${SIG}`));

  // Same giver re-submits: idempotent, nothing counted twice.
  const again = await recordGift(deps(db, { [SIG]: tx() }), "giver1", "postAAAAAAAAAA", SIG);
  assert.equal(again.status, "recorded");
  assert.equal(db.docs.get("posts/postAAAAAAAAAA")!.raisedCents, 1000);
  // Someone else tries to claim the same signature.
  await assert.rejects(recordGift(deps(db, { [SIG]: tx() }), "giver2", "postAAAAAAAAAA", SIG), (e: HttpError) => e.status === 409);

  // Second gift completes the wish ($15 needed).
  const r2 = await recordGift(deps(db, { [SIG2]: tx({ sig: SIG2, lamports: 25_000_000 }) }), "giver1", "postAAAAAAAAAA", SIG2);
  assert.equal(r2.postFunded, true);
  assert.equal(db.docs.get("posts/postAAAAAAAAAA")!.status, "funded");
  assert.equal(db.docs.get("posts/postAAAAAAAAAA")!.giverCount, 1, "same giver counted once");
  assert.equal(db.docs.get("giverStats/giver1")!.wishesGranted, 1);

  await rebuildLeaderboards(db, new Date(BLOCK_TIME * 1000));
  const week = db.docs.get("leaderboards/week")! as { byAmount: { name: string; cents: number }[] };
  assert.equal(week.byAmount[0].name, "Bola Giver");
  assert.equal(week.byAmount[0].cents, 1500);
  assert.equal((db.docs.get("leaderboards/alltime")! as { byAmount: unknown[] }).byAmount.length, 1);
});

test("recordGift rejections", async () => {
  const db = seed();
  const call = (uid: string, txs: Record<string, ParsedTx | null>, extra: Partial<GiftDeps> = {}) => recordGift(deps(db, txs, extra), uid, "postAAAAAAAAAA", SIG);
  const code = async (p: Promise<unknown>) => {
    try {
      await p;
      return "resolved";
    } catch (e) {
      return (e as HttpError).code;
    }
  };
  assert.equal((await call("giver1", {})).status, "pending", "not finalized yet -> pending, retry later");
  assert.equal(await code(call("giver1", { [SIG]: tx({ to: OTHER_ADDR }) })), "no-matching-transfer");
  assert.equal(await code(call("giver2", { [SIG]: tx() })), "no-matching-transfer", "someone else's transfer can't be claimed");
  assert.equal(await code(call("giver1", { [SIG]: tx({ err: "boom" }) })), "failed-tx");
  assert.equal(await code(call("giver1", { [SIG]: tx({ blockTime: Math.floor(POST_TIME / 1000) - 3600 }) })), "before-wish");
  assert.equal(await code(call("giver1", { [SIG]: tx() }, { now: () => NOW + 30 * 86_400_000 })), "too-old");
  assert.equal(await code(call("recv1", { [SIG]: tx() })), "not-giver");
  assert.equal(await code(call("nobody", { [SIG]: tx() })), "no-profile");
  db.docs.set("users/giver1", { ...db.docs.get("users/giver1")!, suspended: true });
  assert.equal(await code(call("giver1", { [SIG]: tx() })), "suspended");
  assert.equal(await code(recordGift(deps(db, {}), "giver2", "missingPost00", SIG)), "no-post");
  assert.equal(db.commits, 0, "nothing written for rejected gifts");
});

test("price at block time: spot for recent gifts, Binance candle or CoinGecko range otherwise", async () => {
  const t = 1_764_660_000;
  const spot = await solPriceAt(async (u) => new Response(JSON.stringify(u.includes("simple/price") ? { solana: { usd: 151.2 } } : {}), { status: 200 }), t, t + 30);
  assert.deepEqual(spot, { usd: 151.2, source: "coingecko-spot" });
  const candle = await solPriceAt(async (u) => {
    if (u.includes("klines")) return new Response(JSON.stringify([[(t - 60) * 1000, "140", "0", "0", "142"], [t * 1000 - 20_000, "150", "0", "0", "152"]]), { status: 200 });
    return new Response("{}", { status: 500 });
  }, t, t + 3600);
  assert.deepEqual(candle, { usd: 151, source: "binance-1m" });
  const range = await solPriceAt(async (u) => {
    if (u.includes("market_chart/range")) return new Response(JSON.stringify({ prices: [[(t - 600) * 1000, 120], [(t + 30) * 1000, 130]] }), { status: 200 });
    return new Response("blocked", { status: 451 });
  }, t, t + 86400);
  assert.deepEqual(range, { usd: 130, source: "coingecko-range" });
  await assert.rejects(solPriceAt(async () => new Response("x", { status: 500 }), t, t + 86400));
});

test("Firestore REST value codec round-trip", () => {
  const d = { s: "x", i: 42, f: 1.5, b: true, n: null, t: new Date("2026-12-02T10:00:00Z"), a: [1, "two"], m: { deep: { k: 7 } } };
  const enc = encodeFields(d);
  assert.deepEqual(enc.i, { integerValue: "42" });
  assert.deepEqual(enc.t, { timestampValue: "2026-12-02T10:00:00.000Z" });
  assert.deepEqual(decodeFields(enc), d);
});

test("Firebase ID token verification (RS256, aud, iss, exp)", async () => {
  const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", publicKey)), kid: "k1" };
  const now = 1_764_660_000;
  const sign = async (claims: object, kid = "k1") => {
    const h = b64urlEncode(JSON.stringify({ alg: "RS256", kid }));
    const p = b64urlEncode(JSON.stringify(claims));
    const s = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(`${h}.${p}`)));
    return `${h}.${p}.${b64urlEncode(s)}`;
  };
  const good = { sub: "uid1", aud: "grantly-app", iss: "https://securetoken.google.com/grantly-app", iat: now - 10, exp: now + 3000 };
  const keys = async () => [jwk as JsonWebKey];
  assert.equal((await verifyFirebaseIdToken(await sign(good), "grantly-app", keys, now)).sub, "uid1");
  await assert.rejects(verifyFirebaseIdToken(await sign({ ...good, aud: "other" }), "grantly-app", keys, now), AuthError);
  await assert.rejects(verifyFirebaseIdToken(await sign({ ...good, iss: "https://evil" }), "grantly-app", keys, now), AuthError);
  await assert.rejects(verifyFirebaseIdToken(await sign({ ...good, exp: now - 1 }), "grantly-app", keys, now), AuthError);
  await assert.rejects(verifyFirebaseIdToken(await sign(good, "unknown"), "grantly-app", keys, now), AuthError);
  const t = await sign(good);
  const forged = t.slice(0, t.lastIndexOf(".") + 1) + b64urlEncode(new Uint8Array(256));
  await assert.rejects(verifyFirebaseIdToken(forged, "grantly-app", keys, now), AuthError);
});

test("giver stats, streaks and badges", () => {
  const a = applyGift(null, [], { cents: 5000, isNewSupporter: true, isNewReceiver: true, isEarly: true, today: "2026-12-01" });
  assert.deepEqual(a.newBadges.sort(), ["first-gift", "generous-heart"]);
  assert.equal(a.rankId, "kindred");
  const b = applyGift(a.stats, a.badges, { cents: 100, isNewSupporter: false, isNewReceiver: false, isEarly: false, today: "2026-12-02" });
  assert.equal(b.stats.streakDays, 2);
  assert.equal(b.stats.wishesGranted, 1);
  assert.deepEqual(b.newBadges, []);
});
