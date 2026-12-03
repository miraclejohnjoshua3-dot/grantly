import type { Timestamp } from "firebase/firestore";

export interface Post {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar: string | null;
  text: string;
  imageUrls: string[];
  neededCents: number;
  raisedCents: number;
  pendingCents?: number;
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
