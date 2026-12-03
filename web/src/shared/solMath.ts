/**
 * Pure SOL money math shared by the web app and the Worker (unit-tested).
 * Lamports are bigint; USD amounts are integer cents. A price is USD per 1 SOL.
 */

export const LAMPORTS_PER_SOL = 1_000_000_000n;
/** Base fee for one signature (Solana's fixed base fee). Priority fees are not used. */
export const BASE_FEE_LAMPORTS = 5_000n;
/**
 * Conservative FALLBACK for the rent-exempt minimum of a 0-data account. The live value comes from
 * getMinimumBalanceForRentExemption(0) and differs per cluster and over time (checked 2026-12-02:
 * mainnet 650,240; devnet 329,600). Using the larger historic value when RPC is unreachable is safe.
 */
export const RENT_EXEMPT_MIN_LAMPORTS = 890_880n;

/** USD cents -> lamports at `priceUsd` (USD per SOL). Rounds down so we never overspend. */
export function usdCentsToLamports(cents: number, priceUsd: number): bigint {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error("bad cents");
  if (!(priceUsd > 0) || !Number.isFinite(priceUsd)) throw new Error("bad price");
  // Work in micro-USD to keep precision: lamports = cents/100 / price * 1e9
  const priceMicro = BigInt(Math.round(priceUsd * 1_000_000));
  return (BigInt(cents) * 10_000n * LAMPORTS_PER_SOL) / priceMicro;
}

/** Lamports -> USD cents at `priceUsd`, rounded to the nearest cent. */
export function lamportsToUsdCents(lamports: bigint, priceUsd: number): number {
  if (lamports < 0n) throw new Error("negative lamports");
  if (!(priceUsd > 0) || !Number.isFinite(priceUsd)) throw new Error("bad price");
  const priceMicro = BigInt(Math.round(priceUsd * 1_000_000));
  // cents = lamports / 1e9 * price * 100 = lamports * priceMicro / 1e13
  const num = lamports * priceMicro;
  const den = 10_000_000_000_000n;
  return Number((num + den / 2n) / den);
}

/** "0.012345678" style SOL string with up to `dp` decimals, trailing zeros trimmed (min 2). */
export function formatSol(lamports: bigint, dp = 6): string {
  const neg = lamports < 0n;
  const a = neg ? -lamports : lamports;
  const whole = a / LAMPORTS_PER_SOL;
  let frac = (a % LAMPORTS_PER_SOL).toString().padStart(9, "0").slice(0, dp);
  frac = frac.replace(/0+$/, "");
  if (frac.length < 2) frac = frac.padEnd(2, "0");
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

/** Parse a user-typed SOL amount ("0.5", "1.25") into lamports; null when invalid. */
export function parseSol(input: string): bigint | null {
  const m = /^(\d{1,9})(?:\.(\d{1,9}))?$/.exec(input.trim());
  if (!m) return null;
  return BigInt(m[1]) * LAMPORTS_PER_SOL + BigInt((m[2] ?? "").padEnd(9, "0"));
}

export interface SendPlan {
  ok: boolean;
  /** Why the send cannot go ahead (shown to the user). */
  reason?: "amount-too-small" | "recipient-needs-rent" | "insufficient" | "would-break-reserve";
  fee: bigint;
  /** Lamports that must stay in the sender account after the send. */
  reserve: bigint;
  /** Largest amount the sender could send right now. */
  maxSendable: bigint;
}

/**
 * Checks a native SOL transfer before signing.
 * - The sender keeps at least the rent-exempt minimum after paying amount + fee, so its account
 *   is never left below rent exemption (Solana rejects that), unless it sends its whole balance
 *   to close the account, which this app never does.
 * - A brand-new recipient account must receive at least the rent-exempt minimum.
 */
export function planTransfer(opts: {
  balance: bigint;
  amount: bigint;
  recipientBalance: bigint;
  fee?: bigint;
  rentExemptMin?: bigint;
}): SendPlan {
  const fee = opts.fee ?? BASE_FEE_LAMPORTS;
  const rent = opts.rentExemptMin ?? RENT_EXEMPT_MIN_LAMPORTS;
  const reserve = rent;
  const maxSendable = opts.balance > fee + reserve ? opts.balance - fee - reserve : 0n;
  const base = { fee, reserve, maxSendable };
  if (opts.amount <= 0n) return { ok: false, reason: "amount-too-small", ...base };
  if (opts.recipientBalance === 0n && opts.amount < rent) return { ok: false, reason: "recipient-needs-rent", ...base };
  if (opts.amount + fee > opts.balance) return { ok: false, reason: "insufficient", ...base };
  if (opts.amount > maxSendable) return { ok: false, reason: "would-break-reserve", ...base };
  return { ok: true, ...base };
}
