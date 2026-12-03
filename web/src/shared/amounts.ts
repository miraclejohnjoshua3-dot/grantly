/** Money helpers shared by web and Worker (integer cents). */

const AMOUNT_RE = /^(\d{1,9})(?:\.(\d{1,2}))?$/;

/** Parse user input ("12", "12.5", 12.5) into integer cents. Returns null when invalid. */
export function parseUsdtToCents(input: unknown): number | null {
  let s: string;
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input < 0) return null;
    s = String(input);
    if (/e/i.test(s)) return null;
  } else if (typeof input === "string") {
    s = input.trim();
  } else {
    return null;
  }
  const m = AMOUNT_RE.exec(s);
  if (!m) return null;
  const whole = Number(m[1]);
  const frac = Number((m[2] ?? "").padEnd(2, "0"));
  const cents = whole * 100 + frac;
  return Number.isSafeInteger(cents) ? cents : null;
}

/** Convert integer cents into token base units for a token with `decimals` decimals (>= 2). */
export function centsToUnits(cents: number, decimals: number): bigint {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error("bad cents");
  if (decimals < 2) throw new Error("decimals must be >= 2");
  return BigInt(cents) * 10n ** BigInt(decimals - 2);
}

/** Convert token base units to whole cents, rounding down. */
export function unitsToCents(units: bigint, decimals: number): number {
  const c = units / 10n ** BigInt(decimals - 2);
  return Number(c);
}

export function centsToString(cents: number): string {
  const neg = cents < 0;
  const a = Math.abs(cents);
  const s = `${Math.floor(a / 100)}.${String(a % 100).padStart(2, "0")}`;
  return neg ? `-${s}` : s;
}
