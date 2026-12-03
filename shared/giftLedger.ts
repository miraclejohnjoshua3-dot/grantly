/**
 * Pure bookkeeping for one verified gift: giver stats, streak, rank and badges.
 * Used by the gift-verifier Worker (and unit-tested). Amounts are USD cents valued at the
 * SOL price when the gift was made, so later price moves never change anyone's rank.
 */
import { BADGE_RULES, badgesFor, rankForCents, type GiverStats } from "./appConfig";
import { nextStreak } from "./time";

export interface StoredGiverStats extends GiverStats {
  streakDays: number;
  lastGiveDay: string | null;
}

export interface GiftContext {
  cents: number;
  isNewSupporter: boolean;
  isNewReceiver: boolean;
  isEarly: boolean;
  /** Calendar day (Africa/Lagos) of the gift, YYYY-MM-DD. */
  today: string;
}

export interface GiftOutcome {
  stats: StoredGiverStats;
  rankId: string;
  rankUp: string | null;
  badges: string[];
  newBadges: string[];
}

export function emptyStats(): StoredGiverStats {
  return { totalGivenCents: 0, givesCount: 0, wishesGranted: 0, maxGiftCents: 0, bestStreak: 0, earlyGives: 0, distinctReceivers: 0, streakDays: 0, lastGiveDay: null };
}

export function isEarlyGift(postCreatedMs: number, giftMs: number): boolean {
  return giftMs - postCreatedMs <= BADGE_RULES.EARLY_SUPPORTER_HOURS * 3600_000;
}

export function applyGift(prev: Partial<StoredGiverStats> | null, earnedBefore: string[], g: GiftContext): GiftOutcome {
  const p = { ...emptyStats(), ...(prev ?? {}) };
  const streak = nextStreak(p.lastGiveDay ?? null, p.streakDays, g.today);
  const stats: StoredGiverStats = {
    totalGivenCents: p.totalGivenCents + g.cents,
    givesCount: p.givesCount + 1,
    wishesGranted: p.wishesGranted + (g.isNewSupporter ? 1 : 0),
    maxGiftCents: Math.max(p.maxGiftCents, g.cents),
    streakDays: streak,
    bestStreak: Math.max(p.bestStreak, streak),
    earlyGives: p.earlyGives + (g.isEarly ? 1 : 0),
    distinctReceivers: p.distinctReceivers + (g.isNewReceiver ? 1 : 0),
    lastGiveDay: g.today,
  };
  const oldRank = rankForCents(p.totalGivenCents);
  const newRank = rankForCents(stats.totalGivenCents);
  const badges = [...new Set([...earnedBefore, ...badgesFor(stats)])];
  const before = new Set(earnedBefore);
  return { stats, rankId: newRank.id, rankUp: newRank.id !== oldRank.id ? newRank.id : null, badges, newBadges: badges.filter((b) => !before.has(b)) };
}
