/**
 * SINGLE SOURCE OF TRUTH shared by the web app and the gift-verifier Worker.
 * Edit the files in /shared only; builds in web/ and worker/ copy them into each package
 * (web/src/shared/ and worker/src/shared/) via scripts/sync-shared.mjs.
 */

/** Product name. Change it here and rebuild both packages. */
export const APP_NAME = "Grantly";
export const TAGLINE = "Wishes, granted.";

/* ---------------------------------------------------------------- network */

export type ClusterKey = "devnet" | "mainnet-beta";

export interface ClusterConfig {
  key: ClusterKey;
  label: string;
  /** Free public JSON-RPC endpoint. Override with VITE_SOLANA_RPC_URL / the Worker's SOLANA_RPC_URL. */
  defaultRpc: string;
  /** Keyless, browser-friendly (CORS) fallbacks tried in order when the main RPC fails. */
  fallbackRpcs: string[];
  /** Explorer link builder base. */
  explorer: string;
  /** Query suffix for explorer links ("" on mainnet). */
  explorerSuffix: string;
  testFundsOnly: boolean;
}

export const CLUSTERS: Record<ClusterKey, ClusterConfig> = {
  devnet: {
    key: "devnet",
    label: "Solana Devnet",
    defaultRpc: "https://api.devnet.solana.com",
    fallbackRpcs: [],
    explorer: "https://explorer.solana.com",
    explorerSuffix: "?cluster=devnet",
    testFundsOnly: true,
  },
  "mainnet-beta": {
    key: "mainnet-beta",
    label: "Solana",
    // Checked 2026-12-03 from a server with an Origin header: publicnode answers getBalance,
    // getLatestBlockhash, getMinimumBalanceForRentExemption, getFeeForMessage, sendTransaction preflight and
    // getSignatureStatuses with CORS "*" and no key. The official endpoint 403s some (datacenter) callers but
    // usually serves browsers; leorpc's free tier is a last resort (rate-limited, rejects the solana-client header).
    defaultRpc: "https://solana-rpc.publicnode.com",
    fallbackRpcs: ["https://api.mainnet-beta.solana.com", "https://solana.leorpc.com/?api_key=FREE"],
    explorer: "https://explorer.solana.com",
    explorerSuffix: "",
    testFundsOnly: false,
  },
};

/** Mainnet (real SOL) unless "devnet" is asked for explicitly (local testing only). Live since 2026-12-03. */
export function resolveCluster(v: string | undefined | null): ClusterConfig {
  return v === "devnet" ? CLUSTERS.devnet : CLUSTERS["mainnet-beta"];
}

export function explorerTxUrl(c: ClusterConfig, signature: string): string {
  return `${c.explorer}/tx/${signature}${c.explorerSuffix}`;
}

export function explorerAddressUrl(c: ClusterConfig, address: string): string {
  return `${c.explorer}/address/${address}${c.explorerSuffix}`;
}

/** Phantom / Solflare default account path (SLIP-0010 ed25519, all hardened). */
export const DERIVATION_PATH = "m/44'/501'/0'/0'";

/** Product limits. Client-side limits are UX guards; the Worker re-checks what it records. */
export const LIMITS = {
  /** Gift presets in USD (paid in SOL at the current price). */
  QUICK_GIVE_USD: [1, 5, 10, 25],
  MIN_GIVE_USD: 1,
  MAX_GIVE_USD: 1000,
  MIN_WITHDRAW_USD: 1,
  MAX_WITHDRAW_USD_PER_DAY: 2000,
  MIN_POST_NEEDED_USD: 1,
  MAX_POST_NEEDED_USD: 10000,
  /** Price older than this (ms) is refetched. */
  PRICE_TTL_MS: 60_000,
  /** The Worker refuses gifts whose transaction is older than the wish (seconds of slack). */
  GIFT_CLOCK_SKEW_SECONDS: 120,
  /** The Worker only records gifts within this many days of the transaction. */
  MAX_GIFT_AGE_DAYS: 7,
};

/* ------------------------------------------------------------------ ranks */

export interface RankTier {
  id: string;
  name: string;
  /** Minimum total given, in whole USDT. */
  minUsdt: number;
  color: string;
  /** Icon key rendered by the web app (see web/src/components/RankIcon.tsx). */
  icon: "seed" | "spark" | "heart" | "shield" | "gem" | "crown";
}

/** Giver ranks by lifetime USDT given. Thresholds are ascending. */
export const RANKS: RankTier[] = [
  { id: "seed", name: "Seed", minUsdt: 0, color: "#8FD9A8", icon: "seed" },
  { id: "spark", name: "Spark", minUsdt: 10, color: "#FFC857", icon: "spark" },
  { id: "kindred", name: "Kindred", minUsdt: 50, color: "#FF8FA3", icon: "heart" },
  { id: "guardian", name: "Guardian", minUsdt: 200, color: "#6CB8FF", icon: "shield" },
  { id: "benefactor", name: "Benefactor", minUsdt: 1000, color: "#B79CFF", icon: "gem" },
  { id: "legend", name: "Legend", minUsdt: 5000, color: "#F5C451", icon: "crown" },
];

export function rankForCents(totalCents: number): RankTier {
  let r = RANKS[0];
  for (const t of RANKS) if (totalCents >= t.minUsdt * 100) r = t;
  return r;
}

export function nextRank(totalCents: number): RankTier | null {
  return RANKS.find((t) => t.minUsdt * 100 > totalCents) ?? null;
}

/* ----------------------------------------------------------------- badges */

export interface GiverStats {
  totalGivenCents: number;
  givesCount: number;
  wishesGranted: number;
  maxGiftCents: number;
  bestStreak: number;
  earlyGives: number;
  distinctReceivers: number;
}

export const BADGE_RULES = {
  GENEROUS_HEART_SINGLE_GIFT_USDT: 50,
  /** A gift counts as "early" when made within this many hours of the wish being posted. */
  EARLY_SUPPORTER_HOURS: 24,
  EARLY_SUPPORTER_GIFTS: 3,
  /** Community Pillar: supported wishes from this many different people. */
  COMMUNITY_PILLAR_PEOPLE: 10,
};

export interface BadgeDef {
  id: string;
  name: string;
  description: string;
  emoji: string;
  earned: (s: GiverStats) => boolean;
}

export const BADGES: BadgeDef[] = [
  { id: "first-gift", name: "First Gift", emoji: "🌱", description: "Granted your first wish.", earned: (s) => s.givesCount >= 1 },
  { id: "wishes-5", name: "5 Wishes Granted", emoji: "✨", description: "Helped grant 5 wishes.", earned: (s) => s.wishesGranted >= 5 },
  { id: "wishes-25", name: "25 Wishes Granted", emoji: "🌟", description: "Helped grant 25 wishes.", earned: (s) => s.wishesGranted >= 25 },
  { id: "wishes-100", name: "100 Wishes Granted", emoji: "💫", description: "Helped grant 100 wishes.", earned: (s) => s.wishesGranted >= 100 },
  {
    id: "generous-heart",
    name: "Generous Heart",
    emoji: "💚",
    description: `Gave ${BADGE_RULES.GENEROUS_HEART_SINGLE_GIFT_USDT} USDT or more in a single gift.`,
    earned: (s) => s.maxGiftCents >= BADGE_RULES.GENEROUS_HEART_SINGLE_GIFT_USDT * 100,
  },
  { id: "streak-7", name: "7-Day Streak", emoji: "🔥", description: "Gave on 7 days in a row.", earned: (s) => s.bestStreak >= 7 },
  { id: "streak-30", name: "30-Day Streak", emoji: "☀️", description: "Gave on 30 days in a row.", earned: (s) => s.bestStreak >= 30 },
  {
    id: "early-supporter",
    name: "Early Supporter",
    emoji: "🌅",
    description: `Gave within ${BADGE_RULES.EARLY_SUPPORTER_HOURS}h of a wish being posted, ${BADGE_RULES.EARLY_SUPPORTER_GIFTS} times.`,
    earned: (s) => s.earlyGives >= BADGE_RULES.EARLY_SUPPORTER_GIFTS,
  },
  {
    id: "community-pillar",
    name: "Community Pillar",
    emoji: "🏛️",
    description: `Supported wishes from ${BADGE_RULES.COMMUNITY_PILLAR_PEOPLE} different people.`,
    earned: (s) => s.distinctReceivers >= BADGE_RULES.COMMUNITY_PILLAR_PEOPLE,
  },
];

export function badgesFor(s: GiverStats): string[] {
  return BADGES.filter((b) => b.earned(s)).map((b) => b.id);
}

/* ------------------------------------------------------------ leaderboard */

export const LEADERBOARD = {
  /** Rows kept per board. */
  SIZE: 25,
  PERIODS: ["week", "month", "alltime"] as const,
  ANONYMOUS_NAME: "Anonymous Giver",
};
export type LeaderboardPeriod = (typeof LEADERBOARD.PERIODS)[number];
