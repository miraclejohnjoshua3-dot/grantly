/**
 * Records one verified gift. Order: cheap reads -> on-chain verification -> price at block time ->
 * one Firestore transaction (gift doc must not exist yet, so a signature can never be counted twice).
 */
import { BADGES, LEADERBOARD, LIMITS, RANKS, explorerTxUrl, resolveCluster, type ClusterKey } from "./shared/appConfig";
import { centsToString } from "./shared/amounts";
import { applyGift, isEarlyGift, type StoredGiverStats } from "./shared/giftLedger";
import { formatSol } from "./shared/solMath";
import { formatTokenAmount } from "./shared/onchain";
import { buildReceipt, type GiftReceipt, type ReceiptAsset } from "./shared/receipt";
import { applyGiftToWish, goalOf, type WishMoney } from "./shared/wishGoal";
import { formatFiat } from "./shared/localMoney";
import { dayId, monthId, weekId } from "./shared/time";
import { ConflictError, type Db, type Doc, type Write } from "./firestore";
import type { PricePoint, TokenQuote } from "./price";
import { getMintInfo, verifyAnyGiftTx, type MintInfo, type Rpc } from "./solana";

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export interface GiftDeps {
  db: Db;
  rpc: Rpc;
  cluster: ClusterKey;
  priceAt: (unixSec: number) => Promise<PricePoint>;
  /** SPL gifts: token price at block time + server-side safety check (CoinGecko on-chain). */
  tokenAt?: (mint: string, unixSec: number, chainMint: MintInfo | null) => Promise<TokenQuote>;
  /** Units per USD at block time for the given currencies (CoinGecko). Missing = unknown. */
  fxAt?: (codes: string[], unixSec: number) => Promise<{ rates: Record<string, number>; source: string }>;
  now?: () => number;
  newId?: () => string;
}

export interface GiftResponse {
  status: "recorded" | "pending";
  signature: string;
  explorerUrl: string | null;
  amountUsd: string | null;
  sol: string | null;
  rankUp: string | null;
  newBadges: string[];
  postFunded: boolean;
  /** What moved: SOL, or an SPL token (symbol + amount). */
  asset?: { kind: "sol" } | { kind: "spl"; mint: string; symbol: string; amount: string };
  /** Value in NGN and USD at the gift's block time (CoinGecko), saved with the gift. */
  receipt?: GiftReceipt | null;
  message?: string;
}

const ms = (v: unknown): number | null => (v instanceof Date ? v.getTime() : null);
const num = (v: unknown): number => (typeof v === "number" ? v : 0);
const optNum = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The money fields of a post document, typed (old posts have only neededCents/raisedCents). */
function wishOf(d: Doc): WishMoney {
  return { neededCents: num(d.neededCents), raisedCents: num(d.raisedCents), goalCurrency: typeof d.goalCurrency === "string" ? d.goalCurrency : null, goalAmount: optNum(d.goalAmount), goalFxPerUsd: optNum(d.goalFxPerUsd), raisedGoal: optNum(d.raisedGoal) };
}

function randomId(): string {
  const a = new Uint8Array(15);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

function fromStored(g: Doc, signature: string): GiftResponse {
  const spl = g.assetKind === "spl";
  return {
    status: "recorded",
    signature,
    explorerUrl: (g.explorerUrl as string) ?? null,
    amountUsd: centsToString(num(g.cents)),
    sol: spl ? null : formatSol(BigInt(String(g.lamports ?? "0"))),
    rankUp: (g.rankUp as string | null) ?? null,
    newBadges: (g.newBadges as string[]) ?? [],
    postFunded: g.postFunded === true,
    asset: spl ? { kind: "spl", mint: String(g.mint), symbol: String(g.symbol ?? "token"), amount: formatTokenAmount(BigInt(String(g.units ?? "0")), num(g.decimals)) } : { kind: "sol" },
    receipt: (g.receipt as GiftReceipt | undefined) ?? null,
  };
}

export async function recordGift(deps: GiftDeps, caller: string, postId: string, signature: string): Promise<GiftResponse> {
  const { db } = deps;
  const now = deps.now ?? (() => Date.now());
  const newId = deps.newId ?? randomId;
  const cluster = resolveCluster(deps.cluster);

  // 1) Cheap checks before touching the chain.
  const first = await db.get([`posts/${postId}`, `users/${caller}`, `gifts/${signature}`]);
  const existing = first.get(`gifts/${signature}`);
  if (existing) {
    if (existing.giverUid === caller && existing.postId === postId) return fromStored(existing, signature);
    throw new HttpError(409, "already-used", "This transaction has already been recorded as a gift.");
  }
  const post = first.get(`posts/${postId}`);
  const giver = first.get(`users/${caller}`);
  if (!post) throw new HttpError(404, "no-post", "This wish doesn't exist.");
  if (!giver) throw new HttpError(403, "no-profile", "Finish setting up your account first.");
  if (giver.role !== "giver") throw new HttpError(403, "not-giver", "Only giver accounts can record gifts.");
  if (giver.suspended === true) throw new HttpError(403, "suspended", "Your account is under review.");
  if (post.hidden === true) throw new HttpError(409, "hidden", "This wish is under review.");
  const receiverUid = String(post.authorId);
  if (receiverUid === caller) throw new HttpError(400, "own-wish", "You can't give to your own wish.");
  const receiver = (await db.get([`users/${receiverUid}`])).get(`users/${receiverUid}`);
  const from = String(giver.address ?? "");
  const to = String(receiver?.address ?? "");
  if (!from || !to) throw new HttpError(409, "no-address", "A wallet address is missing for this gift.");

  // 2) On-chain verification (finalized, correct cluster, SOL or one SPL token from giver to receiver).
  const v = await verifyAnyGiftTx(deps.rpc, deps.cluster, { signature, from, to });
  if (!v.ok) {
    if (v.pending) return { status: "pending", signature, explorerUrl: explorerTxUrl(cluster, signature), amountUsd: null, sol: null, rankUp: null, newBadges: [], postFunded: false, message: v.reason };
    throw new HttpError(422, v.code, v.reason);
  }
  const giftMs = v.blockTime * 1000;
  const postMs = ms(post.createdAt) ?? 0;
  if (giftMs < postMs - LIMITS.GIFT_CLOCK_SKEW_SECONDS * 1000) throw new HttpError(422, "before-wish", "This transfer happened before the wish was posted.");
  if (now() - giftMs > LIMITS.MAX_GIFT_AGE_DAYS * 86_400_000) throw new HttpError(422, "too-old", `Only gifts from the last ${LIMITS.MAX_GIFT_AGE_DAYS} days can be recorded.`);

  // 3) USD value at the time of the gift (Worker's own price lookup), plus the token safety check for SPL gifts.
  let unitUsd: number;
  let unitSource: string;
  let asset: ReceiptAsset;
  let symbol = "SOL";
  if (v.kind === "sol") {
    const price = await deps.priceAt(v.blockTime);
    unitUsd = price.usd;
    unitSource = price.source;
    asset = { kind: "sol", lamports: v.lamports.toString() };
  } else {
    if (!deps.tokenAt) throw new HttpError(422, "token-gifts-off", "Token gifts aren't enabled on this verifier yet.");
    const chainMint = await getMintInfo(deps.rpc, v.mint).catch(() => null);
    const q = await deps.tokenAt(v.mint, v.blockTime, chainMint);
    if (!q.safety.ok) throw new HttpError(422, "unsafe-token", q.safety.blocks[0]?.text ?? "This token can't be safely valued.");
    if (q.decimals !== v.decimals) throw new HttpError(422, "bad-decimals", "Token details don't match the transfer.");
    unitUsd = q.unitUsd;
    unitSource = q.source;
    symbol = q.symbol;
    asset = { kind: "spl", mint: v.mint, symbol: q.symbol, decimals: v.decimals, units: v.units.toString() };
  }
  const goal = goalOf(wishOf(post));
  const fx = deps.fxAt ? await deps.fxAt(["ngn", goal.code], v.blockTime).catch(() => ({ rates: {} as Record<string, number>, source: "none" })) : { rates: {} as Record<string, number>, source: "none" };
  const receipt = buildReceipt({
    asset,
    unitUsd,
    pricedAt: v.blockTime,
    ngnPerUsd: fx.rates.ngn ?? null,
    goal: { code: goal.code, fxPerUsd: fx.rates[goal.code] ?? null },
    sources: { unit: unitSource, fx: fx.source === "none" ? null : fx.source },
  });
  const cents = receipt.usdCents;
  if (cents < 1) throw new HttpError(422, "too-small", "This gift is too small to record.");
  const amountText = v.kind === "sol" ? `${formatSol(v.lamports)} SOL` : `${formatTokenAmount(v.units, v.decimals)} ${symbol}`;

  // 4) Bookkeeping in one transaction.
  const gd = new Date(giftMs);
  const [week, month, today] = [weekId(gd), monthId(gd), dayId(gd)];
  const P = {
    post: `posts/${postId}`,
    giver: `users/${caller}`,
    supporter: `posts/${postId}/supporters/${caller}`,
    stats: `giverStats/${caller}`,
    mark: `giverStats/${caller}/receivers/${receiverUid}`,
    week: `periods/w_${week}/givers/${caller}`,
    weekPost: `periods/w_${week}/givers/${caller}/posts/${postId}`,
    month: `periods/m_${month}/givers/${caller}`,
    monthPost: `periods/m_${month}/givers/${caller}/posts/${postId}`,
    gift: `gifts/${signature}`,
  };
  const tx = await db.begin();
  const d = await db.get(Object.values(P), tx);
  const already = d.get(P.gift);
  if (already) return fromStored(already, signature);
  const p = d.get(P.post)!;
  const g = d.get(P.giver)!;
  const isNewSupporter = !d.get(P.supporter);
  const outcome = applyGift(d.get(P.stats) as Partial<StoredGiverStats> | null, (g.badges as string[]) ?? [], {
    cents,
    isNewSupporter,
    isNewReceiver: !d.get(P.mark),
    isEarly: isEarlyGift(postMs, giftMs),
    today,
  });
  // Naira-first: a wish asked in NGN is funded when the NGN raised (each gift at its block-time rate) reaches the ask.
  const totals = applyGiftToWish(wishOf(p), cents, fx.rates[goal.code] ?? null);
  const raised = totals.raisedCents;
  const postFunded = p.status === "open" && totals.funded;
  const publicGiving = g.publicGiving === true;
  const giverName = publicGiving ? String(g.fullName ?? "") || null : null;
  const giverAvatar = publicGiving ? ((g.avatarUrl as string | null) ?? null) : null;
  const at = new Date(now());
  const explorerUrl = explorerTxUrl(cluster, signature);
  const lamports = v.kind === "sol" ? v.lamports.toString() : "0";
  const assetFields: Doc = v.kind === "sol" ? { assetKind: "sol" } : { assetKind: "spl", mint: v.mint, symbol, decimals: v.decimals, units: v.units.toString() };
  const receiptDoc = receipt as unknown as Doc;

  const postUpdate: Doc = { raisedCents: raised, ...(totals.raisedGoal !== null ? { raisedGoal: totals.raisedGoal } : {}), giverCount: num(p.giverCount) + (isNewSupporter ? 1 : 0), lastGiver: { name: giverName, rank: outcome.rankId, at }, updatedAt: at };
  if (postFunded) Object.assign(postUpdate, { status: "funded", fundedAt: at });
  const supporter = d.get(P.supporter);
  const writes: Write[] = [
    {
      path: P.gift,
      mustNotExist: true,
      data: {
        postId, giverUid: caller, receiverUid, from, to, lamports, cents, priceUsd: unitUsd, priceSource: unitSource, ...assetFields,
        receipt: receiptDoc, goalValue: totals.goalValue, goalCurrency: goal.code, goalFxUsed: totals.fxUsed,
        signature, slot: v.slot, blockTime: gd, explorerUrl, cluster: deps.cluster,
        rankUp: outcome.rankUp, newBadges: outcome.newBadges, postFunded, createdAt: at,
      },
    },
    { path: P.post, merge: true, data: postUpdate },
    { path: `posts/${postId}/gives/${signature}`, data: { giverName, giverAvatar, giverRank: outcome.rankId, cents, lamports, ...assetFields, ngn: receipt.ngn, goalValue: totals.goalValue, explorerUrl, createdAt: at } },
    { path: P.supporter, data: { uid: caller, totalCents: num(supporter?.totalCents) + cents, lastAt: at } },
    { path: P.stats, merge: true, data: { ...outcome.stats, updatedAt: at } },
    { path: P.giver, merge: true, data: { badges: outcome.badges, rank: outcome.rankId } },
  ];
  if (!d.get(P.mark)) writes.push({ path: P.mark, data: { at } });
  const wk = d.get(P.week);
  writes.push({ path: P.week, data: { uid: caller, cents: num(wk?.cents) + cents, wishes: num(wk?.wishes) + (d.get(P.weekPost) ? 0 : 1) } });
  if (!d.get(P.weekPost)) writes.push({ path: P.weekPost, data: { at } });
  const mo = d.get(P.month);
  writes.push({ path: P.month, data: { uid: caller, cents: num(mo?.cents) + cents, wishes: num(mo?.wishes) + (d.get(P.monthPost) ? 0 : 1) } });
  if (!d.get(P.monthPost)) writes.push({ path: P.monthPost, data: { at } });

  const notify = (uid: string, n: Doc) => writes.push({ path: `users/${uid}/notifications/${newId()}`, data: { ...n, read: false, createdAt: at } });
  notify(receiverUid, { type: "gift", title: "You received a gift", body: `${giverName ?? LEADERBOARD.ANONYMOUS_NAME} sent ${amountText} (${receipt.ngn !== null ? `≈ ${formatFiat(receipt.ngn, "ngn")} · ` : "≈ "}$${centsToString(cents)}) toward your wish.`, postId, link: `/post/${postId}` });
  if (postFunded) notify(receiverUid, { type: "funded", title: "Your wish is granted", body: "Your wish is fully funded. When you're ready, share a thank-you with your givers.", postId, link: `/post/${postId}` });
  if (outcome.rankUp) {
    const r = RANKS.find((x) => x.id === outcome.rankUp);
    notify(caller, { type: "rank", title: `You are now ${r?.name ?? outcome.rankUp}`, body: "Thank you for lifting people up. Your new rank shows on your profile.", link: `/u/${caller}` });
  }
  for (const b of outcome.newBadges) {
    const def = BADGES.find((x) => x.id === b);
    if (def) notify(caller, { type: "badge", title: `New badge: ${def.name}`, body: def.description, link: `/u/${caller}` });
  }

  try {
    await db.commit(writes, tx);
  } catch (e) {
    if (e instanceof ConflictError) {
      const again = (await db.get([P.gift])).get(P.gift);
      if (again && again.giverUid === caller) return fromStored(again, signature);
      throw new HttpError(409, "already-used", "This transaction has already been recorded as a gift.");
    }
    throw e;
  }
  return {
    status: "recorded", signature, explorerUrl, amountUsd: centsToString(cents), sol: v.kind === "sol" ? formatSol(v.lamports) : null,
    rankUp: outcome.rankUp, newBadges: outcome.newBadges, postFunded,
    asset: v.kind === "sol" ? { kind: "sol" } : { kind: "spl", mint: v.mint, symbol, amount: formatTokenAmount(v.units, v.decimals) },
    receipt,
  };
}
