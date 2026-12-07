import type { Timestamp } from "firebase/firestore";

export interface Post {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar: string | null;
  text: string;
  imageUrls: string[];
  /** USD value of the ask when it was posted (all wishes). */
  neededCents: number;
  raisedCents: number;
  pendingCents?: number;
  /** Naira-first (2026-12-07): the ask in the receiver's own currency, never re-priced. Absent on older wishes. */
  goalCurrency?: string;
  goalAmount?: number;
  /** Units of goalCurrency per USD when posted (CoinGecko). */
  goalFxPerUsd?: number;
  /** Gifts so far in goalCurrency, each at its block-time rate (written by the Worker). */
  raisedGoal?: number;
  giverCount: number;
  thankYouNote: string | null;
  status: "open" | "funded" | "closed";
  hidden: boolean;
  flagged: boolean;
  lastGiver?: { name: string | null; rank: string; at?: Timestamp } | null;
  createdAt?: Timestamp;
  fundedAt?: Timestamp;
  moderationNote?: string;
}

export interface Give {
  id: string;
  giverName: string | null;
  giverAvatar: string | null;
  giverRank: string;
  cents: number;
  lamports?: string;
  /** "spl" for token gifts (2026-12-07). */
  assetKind?: "sol" | "spl";
  symbol?: string;
  units?: string;
  decimals?: number;
  /** NGN value at the gift's block time. */
  ngn?: number | null;
  explorerUrl: string | null;
  createdAt?: Timestamp;
}

export interface WishUpdate {
  id: string;
  authorId: string;
  kind: "thanks" | "update";
  text: string;
  createdAt?: Timestamp;
}

/** A verified gift (gifts/{signature}), written only by the Worker. */
export interface GiftDoc {
  id: string;
  postId: string;
  giverUid: string;
  receiverUid: string;
  from: string;
  to: string;
  lamports: string;
  cents: number;
  priceUsd: number;
  signature: string;
  explorerUrl: string;
  createdAt?: Timestamp;
}

export interface GiverStatsDoc {
  totalGivenCents?: number;
  givesCount?: number;
  wishesGranted?: number;
  maxGiftCents?: number;
  streakDays?: number;
  bestStreak?: number;
  lastGiveDay?: string;
  positions?: Record<string, { periodId: string; byAmount?: number; byWishes?: number }>;
}

export interface NotificationDoc {
  id: string;
  type: string;
  title: string;
  body: string;
  link?: string;
  postId?: string;
  read: boolean;
  createdAt?: Timestamp;
}
