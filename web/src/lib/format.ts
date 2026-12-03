export function timeAgo(ms: number | null | undefined): string {
  if (!ms) return "now";
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function usdFromCents(cents: number): string {
  return (cents / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Trim a decimal string ("12.500000000000000000") to at most `dp` places, keeping 2. */
export function trimAmount(v: string | undefined | null, dp = 2): string {
  if (!v) return "0.00";
  const [i, f = ""] = v.split(".");
  const frac = f.slice(0, dp).padEnd(2, "0");
  return `${Number(i).toLocaleString()}.${frac}`;
}

export function shortAddress(a: string): string {
  return a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

export function tsMillis(v: unknown): number | null {
  if (v && typeof v === "object" && "toMillis" in v && typeof (v as { toMillis: unknown }).toMillis === "function") {
    return (v as { toMillis: () => number }).toMillis();
  }
  return null;
}

export function amountValid(v: string): boolean {
  return /^\d{1,9}(\.\d{1,2})?$/.test(v.trim());
}
