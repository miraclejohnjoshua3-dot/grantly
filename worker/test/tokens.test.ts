/**
 * Long Tail v2 (2026-12-07): the verifier accepts SPL token gifts, re-runs the token safety check, values gifts at
 * block time in USD and NGN (receipt), and funds naira-first wishes by the naira raised.
 */
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { ConflictError, type Db, type Doc, type QuerySpec, type Write } from "../src/firestore";
import { recordGift, HttpError, type GiftDeps } from "../src/gifts";
import { fxAt, tokenQuoteAt, type CgClient, type TokenQuote } from "../src/price";
import { checkGiftTx, checkSplTransfer, GENESIS, SYSTEM_PROGRAM, type ParsedTx, type Rpc } from "../src/solana";
import { MINTS, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from "../src/shared/onchain";

const GIVER = "5vftMkHL72JaJG6ExQfGAsT2uGVHpRR7oTNUPMs68Y2N";
const RECV = "GcXbfQ5yY3uxCyBNDPBbR5FjumHf89E7YHXuULfGDBBv";
const OTHER = "7QPgyQwNLqnoSwHEuK8wKy2Y3Ani6EHoZRihTuWkwxbc";
const GIVER_ATA = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const RECV_ATA = "HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH";
const SIG = "7".repeat(87);
const POST_TIME = Date.UTC(2026, 11, 7, 8, 0, 0);
const BLOCK = Math.floor(POST_TIME / 1000) + 1800;
const NOW = BLOCK * 1000 + 60_000;

function splTx(o: Partial<{ mint: string; amount: string; decimals: number; authority: string; dstOwner: string; program: string; type: string; extra: ParsedTx["transaction"]["message"]["instructions"]; err: unknown }> = {}): ParsedTx {
  const mint = o.mint ?? MINTS.USDC;
  return {
    slot: 999,
    blockTime: BLOCK,
    meta: {
      err: o.err ?? null,
      preTokenBalances: [{ accountIndex: 1, mint, owner: GIVER, programId: TOKEN_PROGRAM, uiTokenAmount: { amount: "50000000", decimals: 6 } }],
      postTokenBalances: [
        { accountIndex: 1, mint, owner: GIVER, programId: TOKEN_PROGRAM },
        { accountIndex: 2, mint, owner: o.dstOwner ?? RECV, programId: TOKEN_PROGRAM },
      ],
    },
    transaction: {
      signatures: [SIG],
      message: {
        accountKeys: [{ pubkey: GIVER }, { pubkey: GIVER_ATA }, { pubkey: RECV_ATA }, { pubkey: mint }],
        instructions: [
          { programId: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", parsed: { type: "createIdempotent", info: {} } },
          {
            programId: o.program ?? TOKEN_PROGRAM,
            program: "spl-token",
            parsed: { type: o.type ?? "transferChecked", info: { source: GIVER_ATA, destination: RECV_ATA, authority: o.authority ?? GIVER, mint, tokenAmount: { amount: o.amount ?? "5000000", decimals: o.decimals ?? 6 } } },
          },
          ...(o.extra ?? []),
        ],
      },
    },
  };
}

const expect = { signature: SIG, from: GIVER, to: RECV };

test("checkSplTransfer: accepts a transferChecked into the receiver's token account", () => {
  const r = checkSplTransfer(splTx(), expect);
  assert.deepEqual(r, { ok: true, mint: MINTS.USDC, units: 5_000_000n, decimals: 6, blockTime: BLOCK, slot: 999 });
});

test("checkSplTransfer: refuses wrong owner, wrong signer, unchecked transfer, Token-2022 and failed transactions", () => {
  const code = (t: ParsedTx) => (checkSplTransfer(t, expect) as { code: string }).code;
  assert.equal(code(splTx({ dstOwner: OTHER })), "no-matching-transfer", "destination owned by someone else");
  assert.equal(code(splTx({ authority: OTHER })), "no-matching-transfer", "signed by another wallet");
  assert.equal(code(splTx({ type: "transfer" })), "no-matching-transfer", "unchecked transfer has no mint");
  assert.equal(code(splTx({ program: TOKEN_2022_PROGRAM })), "no-matching-transfer", "Token-2022 not accepted yet");
  assert.equal(code(splTx({ err: { InstructionError: [1, "x"] } })), "failed-tx");
  assert.equal((checkSplTransfer(null, expect) as { pending?: boolean }).pending, true);
});

test("checkGiftTx: SOL gifts unchanged, SPL detected, SOL+token in one gift refused", () => {
  const sol = checkGiftTx(
    { slot: 1, blockTime: BLOCK, meta: { err: null }, transaction: { signatures: [SIG], message: { instructions: [{ programId: SYSTEM_PROGRAM, parsed: { type: "transfer", info: { source: GIVER, destination: RECV, lamports: 1000 } } }] } } },
    expect,
  );
  assert.equal(sol.ok && sol.kind, "sol");
  const spl = checkGiftTx(splTx(), expect);
  assert.equal(spl.ok && spl.kind, "spl");
  const mixed = checkGiftTx(splTx({ extra: [{ programId: SYSTEM_PROGRAM, parsed: { type: "transfer", info: { source: GIVER, destination: RECV, lamports: 1000 } } }] }), expect);
  assert.equal((mixed as { code: string }).code, "mixed-assets");
});

/* ------------------------------------------------------------- recordGift */

class MemDb implements Db {
  docs = new Map<string, Doc>();
  async get(paths: string[]) {
    return new Map(paths.map((p) => [p, this.docs.has(p) ? structuredClone(this.docs.get(p)!) : null]));
  }
  async begin() {
    return "tx";
  }
  async commit(writes: Write[]) {
    for (const w of writes) if (w.mustNotExist && this.docs.has(w.path)) throw new ConflictError("exists");
    for (const w of writes) this.docs.set(w.path, w.merge ? { ...(this.docs.get(w.path) ?? {}), ...structuredClone(w.data) } : structuredClone(w.data));
  }
  async query(_q: QuerySpec) {
    return [];
  }
}

function seed(post: Doc): MemDb {
  const db = new MemDb();
  db.docs.set("users/giver1", { fullName: "Bola Giver", role: "giver", address: GIVER, publicGiving: true, badges: [], rank: "seed", suspended: false });
  db.docs.set("users/recv1", { fullName: "Amaka Receiver", role: "receiver", address: RECV, badges: [], rank: "seed", suspended: false });
  db.docs.set("posts/postNGNAAAAAAA", { authorId: "recv1", status: "open", hidden: false, raisedCents: 0, giverCount: 0, createdAt: new Date(POST_TIME), ...post });
  return db;
}

function rpc(t: ParsedTx | null, mintFreeze: string | null = null): Rpc {
  return async (method) => {
    if (method === "getGenesisHash") return GENESIS.devnet;
    if (method === "getTransaction") return t;
    if (method === "getAccountInfo") return { value: { owner: TOKEN_PROGRAM, data: { parsed: { type: "mint", info: { decimals: 6, mintAuthority: null, freezeAuthority: mintFreeze } } } } };
    throw new Error(method);
  };
}

const safeUsdc: TokenQuote = { mint: MINTS.USDC, symbol: "USDC", decimals: 6, unitUsd: 1.0, source: "coingecko-range", safety: { ok: true, blocks: [], notes: [], liquidityUsd: 5e8 } };
const NGN_PER_USD = 1500;

function deps(db: MemDb, t: ParsedTx | null, extra: Partial<GiftDeps> = {}): GiftDeps {
  let i = 0;
  return {
    db,
    rpc: rpc(t),
    cluster: "devnet",
    priceAt: async () => ({ usd: 200, source: "test" }),
    tokenAt: async () => safeUsdc,
    fxAt: async (codes) => ({ rates: Object.fromEntries(codes.filter((c) => c !== "usd").map((c) => [c, c === "ngn" ? NGN_PER_USD : 20])), source: "coingecko-range" }),
    now: () => NOW,
    newId: () => `n${++i}`,
    ...extra,
  };
}

test("recordGift accepts a USDC gift: valued at block time, receipt in NGN + USD saved with the gift", async () => {
  const db = seed({ neededCents: 8000, goalCurrency: "ngn", goalAmount: 120000, goalFxPerUsd: 1500, raisedGoal: 0 });
  const r = await recordGift(deps(db, splTx({ amount: "5000000" })), "giver1", "postNGNAAAAAAA", SIG);
  assert.equal(r.status, "recorded");
  assert.equal(r.amountUsd, "5.00");
  assert.equal(r.sol, null);
  assert.deepEqual(r.asset, { kind: "spl", mint: MINTS.USDC, symbol: "USDC", amount: "5" });
  assert.equal(r.receipt?.ngn, 7500);
  assert.equal(r.receipt?.usdCents, 500);
  assert.equal(r.receipt?.pricedAt, BLOCK);
  const g = db.docs.get(`gifts/${SIG}`)!;
  assert.equal(g.assetKind, "spl");
  assert.equal(g.units, "5000000");
  assert.equal((g.receipt as { ngnPerUsd: number }).ngnPerUsd, NGN_PER_USD);
  const post = db.docs.get("posts/postNGNAAAAAAA")!;
  assert.equal(post.raisedCents, 500);
  assert.equal(post.raisedGoal, 7500, "naira raised at the block-time rate");
  assert.equal(post.status, "open");
  const note = [...db.docs.entries()].find(([p]) => p.startsWith("users/recv1/notifications/"))![1];
  assert.match(String(note.body), /5 USDC \(≈ ₦7,500 · \$5\.00\)/);
});

test("recordGift: a naira wish is funded when the naira raised reaches the naira asked", async () => {
  const db = seed({ neededCents: 8000, goalCurrency: "ngn", goalAmount: 120000, goalFxPerUsd: 1500, raisedGoal: 112500, raisedCents: 7500 });
  const r = await recordGift(deps(db, splTx({ amount: "5000000" })), "giver1", "postNGNAAAAAAA", SIG);
  assert.equal(r.postFunded, true);
  assert.equal(db.docs.get("posts/postNGNAAAAAAA")!.status, "funded");
});

test("recordGift refuses an unsafe token with the plain reason, and token gifts when the verifier has no token pricing", async () => {
  const blocked: TokenQuote = { ...safeUsdc, symbol: "RUG", safety: { ok: false, blocks: [{ code: "freeze-authority", text: "Someone can still freeze RUG, which could lock the receiver's gift. Grantly blocks tokens like this." }], notes: [], liquidityUsd: 50_000 } };
  await assert.rejects(recordGift(deps(seed({ neededCents: 8000 }), splTx(), { tokenAt: async () => blocked }), "giver1", "postNGNAAAAAAA", SIG), (e: HttpError) => e.code === "unsafe-token" && /freeze/.test(e.message));
  await assert.rejects(recordGift(deps(seed({ neededCents: 8000 }), splTx(), { tokenAt: undefined }), "giver1", "postNGNAAAAAAA", SIG), (e: HttpError) => e.code === "token-gifts-off");
});

test("recordGift: old USD wishes and SOL gifts still work, now with an NGN receipt", async () => {
  const db = seed({ neededCents: 1500 });
  const solTx: ParsedTx = { slot: 5, blockTime: BLOCK, meta: { err: null }, transaction: { signatures: [SIG], message: { instructions: [{ programId: SYSTEM_PROGRAM, parsed: { type: "transfer", info: { source: GIVER, destination: RECV, lamports: 50_000_000 } } }] } } };
  const r = await recordGift(deps(db, solTx), "giver1", "postNGNAAAAAAA", SIG);
  assert.equal(r.amountUsd, "10.00");
  assert.equal(r.receipt?.ngn, 15000);
  assert.equal(db.docs.get("posts/postNGNAAAAAAA")!.raisedGoal, undefined, "legacy wish keeps USD totals only");
});

/* ------------------------------------------------- pricing at block time */

function fakeCg(routes: Record<string, unknown>): CgClient & { seen: string[] } {
  const seen: string[] = [];
  const hit = async (path: string) => {
    seen.push(path);
    // Longest matching key wins ("/pools/x/ohlcv/minute" also contains "/pools").
    const k = Object.keys(routes).filter((x) => path.includes(x)).sort((a, b) => b.length - a.length)[0];
    if (k) return routes[k];
    throw new Error(`HTTP 404 ${path}`);
  };
  return { market: hit, onchain: hit, seen };
}

const multi = (mint: string, symbol: string, price: string, reserve: string, cgId: string | null) => ({ data: [{ attributes: { address: mint, symbol, name: symbol, decimals: 6, price_usd: price, total_reserve_in_usd: reserve, coingecko_coin_id: cgId } }] });
const pools = (mint: string, reserves: number[]) => ({ data: reserves.map((r, i) => ({ attributes: { address: `${"P".repeat(42)}${i + 1}`, name: "X / SOL", reserve_in_usd: String(r) }, relationships: { base_token: { data: { id: `solana_${mint}` } } } })) });

test("tokenQuoteAt: CoinGecko range price at block time; freeze authority read from the mint account blocks", async () => {
  const mint = MINTS.JUP;
  const cg = fakeCg({
    "/tokens/multi/": multi(mint, "JUP", "0.80", "9000000", "jupiter-exchange-solana"),
    "/info": { data: { attributes: { mint_authority: "no", freeze_authority: "no", holders: { count: 900000, distribution_percentage: { top_10: "40" } } } } },
    "/pools": pools(mint, [3_000_000, 1_000_000]),
    "/coins/jupiter-exchange-solana/market_chart/range": { prices: [[(BLOCK - 300) * 1000, 0.79], [(BLOCK + 20) * 1000, 0.81]] },
  });
  const ok = await tokenQuoteAt(cg, mint, BLOCK, { program: TOKEN_PROGRAM, decimals: 6, mintAuthority: null, freezeAuthority: null }, BLOCK + 3600);
  assert.equal(ok.unitUsd, 0.81, "nearest point to the block time");
  assert.equal(ok.source, "coingecko-range");
  assert.equal(ok.safety.ok, true);
  const frozen = await tokenQuoteAt(cg, mint, BLOCK, { program: TOKEN_PROGRAM, decimals: 6, mintAuthority: null, freezeAuthority: OTHER }, BLOCK + 3600);
  assert.equal(frozen.safety.ok, false);
  assert.equal(frozen.safety.blocks[0].code, "freeze-authority");
});

test("tokenQuoteAt: no CoinGecko id -> on-chain minute candle; thin liquidity is blocked", async () => {
  const mint = "So1ScamToken1111111111111111111111111111111";
  const cg = fakeCg({
    "/tokens/multi/": multi(mint, "TINY", "0.002", "4000", null),
    "/info": { data: { attributes: { mint_authority: "no", freeze_authority: "no" } } },
    "/pools": pools(mint, [3000, 900]),
    "/ohlcv/minute": { data: { attributes: { ohlcv_list: [[BLOCK + 60, 0.0021, 0.0022, 0.002, 0.00205, 100], [BLOCK - 60, 0.002, 0.002, 0.0019, 0.00199, 10]] } } },
  });
  const q = await tokenQuoteAt(cg, mint, BLOCK, null, BLOCK + 3600);
  assert.equal(q.source, "geckoterminal-ohlcv");
  assert.ok(q.unitUsd > 0);
  assert.equal(q.safety.ok, false);
  assert.equal(q.safety.blocks[0].code, "low-liquidity");
  assert.match(q.safety.blocks[0].text, /can't be safely valued/);
});

test("fxAt: NGN per USD at block time from SOL's CoinGecko price in both currencies", async () => {
  const cg = fakeCg({
    "/coins/solana/market_chart/range?vs_currency=usd": { prices: [[BLOCK * 1000, 100]] },
    "/coins/solana/market_chart/range?vs_currency=ngn": { prices: [[BLOCK * 1000, 150000]] },
  });
  const r = await fxAt(cg, ["ngn", "usd", "ngn"], BLOCK, BLOCK + 3600);
  assert.deepEqual(r.rates, { ngn: 1500 });
  const recent = fakeCg({ "/simple/price": { solana: { usd: 100, ngn: 152000, zar: 1800 } } });
  assert.deepEqual((await fxAt(recent, ["ngn", "zar"], BLOCK, BLOCK + 30)).rates, { ngn: 1520, zar: 18 });
});
