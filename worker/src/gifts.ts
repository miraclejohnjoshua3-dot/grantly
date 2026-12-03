/**
 * Records one verified gift. Order: cheap reads -> on-chain verification -> price at block time ->
 * one Firestore transaction (gift doc must not exist yet, so a signature can never be counted twice).
 */
import { BADGES, LEADERBOARD, LIMITS, RANKS, explorerTxUrl, resolveCluster, type ClusterKey } from "./shared/appConfig";
import { centsToString } from "./shared/amounts";
import { applyGift, isEarlyGift, type StoredGiverStats } from "./shared/giftLedger";
import { formatSol, lamportsToUsdCents } from "./shared/solMath";
import { dayId, monthId, weekId } from "./shared/time";
import { ConflictError, type Db, type Doc, type Write } from "./firestore";
import type { PricePoint } from "./price";
import { verifyGiftTx, type Rpc } from "./solana";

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
  message?: string;
}

const ms = (v: unknown): number | null => (v instanceof Date ? v.getTime() : null);
const num = (v: unknown): number => (typeof v === "number" ? v : 0);

function randomId(): string {
  const a = new Uint8Array(15);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

function fromStored(g: Doc, signature: string): GiftResponse {
  return {
    status: "recorded",
    signature,
    explorerUrl: (g.explorerUrl as string) ?? null,
    amountUsd: centsToString(num(g.cents)),
    sol: formatSol(BigInt(String(g.lamports ?? "0"))),
    rankUp: (g.rankUp as string | null) ?? null,
    newBadges: (g.newBadges as string[]) ?? [],
    postFunded: g.postFunded === true,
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

  // 2) On-chain verification (finalized, correct cluster, SOL transfer from giver to receiver).
  const v = await verifyGiftTx(deps.rpc, deps.cluster, { signature, from, to });
  if (!v.ok) {
    if (v.pending) return { status: "pending", signature, explorerUrl: explorerTxUrl(cluster, signature), amountUsd: null, sol: null, rankUp: null, newBadges: [], postFunded: false, message: v.reason };
    throw new HttpError(422, v.code, v.reason);
  }
  const giftMs = v.blockTime * 1000;
  const postMs = ms(post.createdAt) ?? 0;
  if (giftMs < postMs - LIMITS.GIFT_CLOCK_SKEW_SECONDS * 1000) throw new HttpError(422, "before-wish", "This transfer happened before the wish was posted.");
  if (now() - giftMs > LIMITS.MAX_GIFT_AGE_DAYS * 86_400_000) throw new HttpError(422, "too-old", `Only gifts from the last ${LIMITS.MAX_GIFT_AGE_DAYS} days can be recorded.`);

  // 3) USD value at the time of the gift (Worker's own price lookup).
  const price = await deps.priceAt(v.blockTime);
  const cents = lamportsToUsdCents(v.lamports, price.usd);
  if (cents < 1) throw new HttpError(422, "too-small", "This gift is too small to record.");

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
  const raised = num(p.raisedCents) + cents;
  const postFunded = p.status === "open" && raised >= num(p.neededCents);
  const publicGiving = g.publicGiving === true;
  const giverName = publicGiving ? String(g.fullName ?? "") || null : null;
  const giverAvatar = publicGiving ? ((g.avatarUrl as string | null) ?? null) : null;
  const at = new Date(now());
  const explorerUrl = explorerTxUrl(cluster, signature);
  const lamports = v.lamports.toString();

  const postUpdate: Doc = { raisedCents: raised, giverCount: num(p.giverCount) + (isNewSupporter ? 1 : 0), lastGiver: { name: giverName, rank: outcome.rankId, at }, updatedAt: at };
  if (postFunded) Object.assign(postUpdate, { status: "funded", fundedAt: at });
  const supporter = d.get(P.supporter);
  const writes: Write[] = [
    {
      path: P.gift,
      mustNotExist: true,
      data: {
        postId, giverUid: caller, receiverUid, from, to, lamports, cents, priceUsd: price.usd, priceSource: price.source,
        signature, slot: v.slot, blockTime: gd, explorerUrl, cluster: deps.cluster,
        rankUp: outcome.rankUp, newBadges: outcome.newBadges, postFunded, createdAt: at,
      },
    },
    { path: P.post, merge: true, data: postUpdate },
    { path: `posts/${postId}/gives/${signature}`, data: { giverName, giverAvatar, giverRank: outcome.rankId, cents, lamports, explorerUrl, createdAt: at } },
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
  notify(receiverUid, { type: "gift", title: "You received a gift", body: `${giverName ?? LEADERBOARD.ANONYMOUS_NAME} sent ${formatSol(v.lamports)} SOL (≈ $${centsToString(cents)}) toward your wish.`, postId, link: `/post/${postId}` });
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
  return { status: "recorded", signature, explorerUrl, amountUsd: centsToString(cents), sol: formatSol(v.lamports), rankUp: outcome.rankUp, newBadges: outcome.newBadges, postFunded };
}
