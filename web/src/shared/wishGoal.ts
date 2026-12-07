/**
 * Naira-first wishes (built 2026-12-07 for the Long Tail entry). Pure helpers shared by web and Worker.
 *
 * A wish is asked for in the receiver's own currency (NGN by default) and stored as:
 *   goalCurrency  "ngn"            CoinGecko vs_currency code
 *   goalAmount    120000           what the receiver asked for, in that currency (never re-priced)
 *   goalFxPerUsd  1356.2           units of goalCurrency per US dollar when the wish was posted (CoinGecko)
 *   neededCents   8848             the USD value when it was posted (kept for ranks, limits and old clients)
 *   raisedGoal    86400            gifts so far, each valued in goalCurrency at its own block time (Worker)
 *
 * Old wishes have only neededCents/raisedCents. They read as USD wishes (goalCurrency "usd").
 * Progress is goal-currency based (₦86,400 of ₦120,000 = 72%), and shown in the viewer's currency by
 * converting live with the CoinGecko snapshot (1 NGN = 1/fxPerUsd(ngn) USD = fxPerUsd(viewer)/fxPerUsd(ngn) viewer units).
 */
import { fiatInfo, FIAT_CODES, fiatPerUsd, type MarketSnapshot } from "./localMoney";

/** The wish fields these helpers read. Matches the Firestore post document. */
export interface WishMoney {
  neededCents: number;
  raisedCents?: number;
  goalCurrency?: string | null;
  goalAmount?: number | null;
  goalFxPerUsd?: number | null;
  raisedGoal?: number | null;
}

export interface Goal {
  code: string;
  amount: number;
  raised: number;
  /** Units of `code` per USD when the wish was posted (1 for USD wishes). */
  fxAtPost: number;
  /** true for a wish posted before naira-first (or asked in USD). */
  legacy: boolean;
}

const pos = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
const nonNeg = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0);

/** USD limits for a wish (same as before naira-first): $1 to $10,000 at today's rate. */
export const WISH_MIN_CENTS = 100;
export const WISH_MAX_CENTS = 1_000_000;

export function goalOf(w: WishMoney): Goal {
  const code = typeof w.goalCurrency === "string" && FIAT_CODES.includes(w.goalCurrency) ? w.goalCurrency : null;
  if (code && pos(w.goalAmount) && (code === "usd" || pos(w.goalFxPerUsd))) {
    return { code, amount: w.goalAmount, raised: nonNeg(w.raisedGoal), fxAtPost: code === "usd" ? 1 : (w.goalFxPerUsd as number), legacy: false };
  }
  return { code: "usd", amount: Math.max(0, w.neededCents) / 100, raised: nonNeg(w.raisedCents) / 100, fxAtPost: 1, legacy: true };
}

/** Round an amount the way people use the currency (₦ whole naira, $ cents). */
export function roundFiat(amount: number, code: string): number {
  const f = 10 ** fiatInfo(code).decimals;
  return Math.round(amount * f) / f;
}

export type GoalDraft =
  | { ok: true; goalCurrency: string; goalAmount: number; goalFxPerUsd: number; neededCents: number }
  | { ok: false; reason: "no-rate" | "too-small" | "too-large" | "invalid" };

/** What a receiver typed ("120000" in NGN) -> the fields saved with the wish, at today's CoinGecko rate. */
export function draftGoal(amount: number | null, code: string, snap: Pick<MarketSnapshot, "rates"> | null): GoalDraft {
  if (amount === null || !Number.isFinite(amount) || amount <= 0) return { ok: false, reason: "invalid" };
  const fx = fiatPerUsd(snap, code);
  if (fx === null) return { ok: false, reason: "no-rate" };
  const neededCents = Math.round((amount / fx) * 100);
  if (neededCents < WISH_MIN_CENTS) return { ok: false, reason: "too-small" };
  if (neededCents > WISH_MAX_CENTS) return { ok: false, reason: "too-large" };
  return { ok: true, goalCurrency: code, goalAmount: roundFiat(amount, code), goalFxPerUsd: fx, neededCents };
}

/** Convert an amount between two currencies with the live snapshot. Same currency = unchanged (no drift). */
export function convertFiat(amount: number, from: string, to: string, snap: Pick<MarketSnapshot, "rates"> | null): number | null {
  if (from === to) return amount;
  const a = fiatPerUsd(snap, from);
  const b = fiatPerUsd(snap, to);
  return a === null || b === null ? null : (amount / a) * b;
}

export interface WishProgress {
  goal: Goal;
  /** 0..1, measured in the goal currency (what the receiver asked for). */
  fraction: number;
  /** In the viewer's currency, converted live (null while prices are unavailable). */
  viewer: { code: string; goal: number; raised: number; remaining: number } | null;
  /** What is still needed, in USD cents at today's rate (for "covers X%" and gift limits). */
  remainingUsdCents: number;
  funded: boolean;
}

export function wishProgress(w: WishMoney, snap: Pick<MarketSnapshot, "rates"> | null, viewerCode: string): WishProgress {
  const goal = goalOf(w);
  const fraction = goal.amount > 0 ? Math.min(1, goal.raised / goal.amount) : 0;
  const remainingGoal = Math.max(0, goal.amount - goal.raised);
  const vGoal = convertFiat(goal.amount, goal.code, viewerCode, snap);
  const vRaised = convertFiat(goal.raised, goal.code, viewerCode, snap);
  const viewer = vGoal === null || vRaised === null ? null : { code: viewerCode, goal: vGoal, raised: vRaised, remaining: Math.max(0, vGoal - vRaised) };
  // Remaining in USD: live rate if known, else the rate at posting (never 0 by accident).
  const fxNow = goal.code === "usd" ? 1 : fiatPerUsd(snap, goal.code) ?? goal.fxAtPost;
  const remainingUsdCents = goal.legacy ? Math.max(0, w.neededCents - nonNeg(w.raisedCents)) : Math.round((remainingGoal / fxNow) * 100);
  return { goal, fraction, viewer, remainingUsdCents, funded: goal.raised >= goal.amount && goal.amount > 0 };
}

/** A gift's value in the wish's own currency, at the FX rate of the gift's block time. */
export function giftGoalValue(usdCents: number, goalCode: string, fxPerUsdAtGift: number | null | undefined): number | null {
  if (goalCode === "usd") return usdCents / 100;
  if (!pos(fxPerUsdAtGift)) return null;
  return roundFiat((usdCents / 100) * fxPerUsdAtGift, goalCode);
}

/**
 * New running totals after a verified gift (Worker). A naira wish is funded when the naira raised reaches
 * the naira asked, so a falling SOL price can never mark it funded early. When the block-time FX is
 * unknown the gift is valued at the rate the wish was posted with (and that is recorded on the gift).
 */
export function applyGiftToWish(w: WishMoney, usdCents: number, fxPerUsdAtGift: number | null | undefined) {
  const goal = goalOf(w);
  const raisedCents = nonNeg(w.raisedCents) + usdCents;
  if (goal.legacy) return { raisedCents, raisedGoal: null as number | null, goalValue: usdCents / 100, fxUsed: 1, funded: raisedCents >= w.neededCents };
  const fxUsed = goal.code === "usd" ? 1 : pos(fxPerUsdAtGift) ? fxPerUsdAtGift : goal.fxAtPost;
  const goalValue = giftGoalValue(usdCents, goal.code, fxUsed) ?? 0;
  const raisedGoal = roundFiat(goal.raised + goalValue, goal.code);
  return { raisedCents, raisedGoal, goalValue, fxUsed, funded: raisedGoal >= goal.amount };
}
