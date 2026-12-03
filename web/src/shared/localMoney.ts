/**
 * "Local Value" (built 2026-12-03 for the Long Tail hackathon): pure helpers that turn CoinGecko
 * SOL prices into amounts in the user's own currency (NGN, ZAR, INR, ...). Shared by web and Worker,
 * unit-tested, no network or DOM here.
 *
 * Every fiat amount is derived from CoinGecko's /simple/price for SOL in many vs_currencies:
 *   1 USD in NGN = (SOL in NGN) / (SOL in USD)
 * so one API call prices every currency the app supports.
 */

export const COINGECKO_ATTRIBUTION_URL = "https://www.coingecko.com?utm_source=grantly&utm_medium=referral";

/* ------------------------------------------------------------- API access */

/** public = keyless api.coingecko.com, demo = free Demo key, pro = paid/Analyst key (pro-api host). */
export type CoinGeckoPlan = "public" | "demo" | "pro";

export function coingeckoPlan(key: string | undefined | null, plan: string | undefined | null): CoinGeckoPlan {
  if (!key) return "public";
  return plan === "pro" ? "pro" : "demo";
}

export function coingeckoBase(plan: CoinGeckoPlan): string {
  return plan === "pro" ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
}

/** Auth header for the plan. Never log the returned object. */
export function coingeckoHeaders(plan: CoinGeckoPlan, key: string | undefined | null): Record<string, string> {
  const h: Record<string, string> = { accept: "application/json" };
  if (key && plan === "demo") h["x-cg-demo-api-key"] = key;
  if (key && plan === "pro") h["x-cg-pro-api-key"] = key;
  return h;
}

/* ------------------------------------------------------------- currencies */

export interface Fiat {
  /** CoinGecko vs_currency code (lowercase). */
  code: string;
  name: string;
  /** Quick-give buttons in this currency (round, everyday amounts). */
  presets: number[];
  /** Decimals people actually use when paying. */
  decimals: 0 | 2;
}

/** Currencies offered in the picker. All are CoinGecko vs_currencies (checked 2026-12-03). */
export const FIATS: Fiat[] = [
  { code: "usd", name: "US dollar", presets: [1, 5, 10, 25], decimals: 2 },
  { code: "ngn", name: "Nigerian naira", presets: [1000, 5000, 10000, 25000], decimals: 0 },
  { code: "zar", name: "South African rand", presets: [20, 100, 200, 500], decimals: 2 },
  { code: "eur", name: "Euro", presets: [1, 5, 10, 25], decimals: 2 },
  { code: "gbp", name: "British pound", presets: [1, 5, 10, 20], decimals: 2 },
  { code: "inr", name: "Indian rupee", presets: [100, 500, 1000, 2000], decimals: 0 },
  { code: "php", name: "Philippine peso", presets: [100, 300, 500, 1500], decimals: 0 },
  { code: "pkr", name: "Pakistani rupee", presets: [300, 1500, 3000, 7000], decimals: 0 },
  { code: "bdt", name: "Bangladeshi taka", presets: [100, 500, 1000, 3000], decimals: 0 },
  { code: "idr", name: "Indonesian rupiah", presets: [20000, 80000, 150000, 400000], decimals: 0 },
  { code: "myr", name: "Malaysian ringgit", presets: [5, 20, 50, 100], decimals: 2 },
  { code: "brl", name: "Brazilian real", presets: [5, 25, 50, 150], decimals: 2 },
  { code: "mxn", name: "Mexican peso", presets: [20, 100, 200, 500], decimals: 2 },
  { code: "cad", name: "Canadian dollar", presets: [2, 5, 15, 35], decimals: 2 },
  { code: "aud", name: "Australian dollar", presets: [2, 5, 15, 40], decimals: 2 },
];

export const FIAT_CODES = FIATS.map((f) => f.code);

export function fiatInfo(code: string): Fiat {
  return FIATS.find((f) => f.code === code) ?? FIATS[0];
}

/** Best guess of the user's currency from their device time zone and language. Falls back to USD. */
export function guessFiat(timeZone: string | undefined, locale: string | undefined): string {
  const tz = timeZone ?? "";
  const byTz: [RegExp, string][] = [
    [/^Africa\/Lagos$/, "ngn"],
    [/^Africa\/Johannesburg$/, "zar"],
    [/^Asia\/(Kolkata|Calcutta)$/, "inr"],
    [/^Asia\/Manila$/, "php"],
    [/^Asia\/Karachi$/, "pkr"],
    [/^Asia\/(Dhaka|Dacca)$/, "bdt"],
    [/^Asia\/(Jakarta|Makassar|Jayapura|Pontianak)$/, "idr"],
    [/^Asia\/Kuala_Lumpur$/, "myr"],
    [/^America\/Sao_Paulo$/, "brl"],
    [/^America\/Mexico_City$/, "mxn"],
    [/^Europe\/London$/, "gbp"],
    [/^Australia\//, "aud"],
    [/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax)$/, "cad"],
    [/^Europe\/(Berlin|Paris|Madrid|Rome|Amsterdam|Brussels|Vienna|Dublin|Lisbon|Helsinki|Athens)$/, "eur"],
  ];
  for (const [re, c] of byTz) if (re.test(tz)) return c;
  const region = (locale ?? "").split(/[-_]/)[1]?.toUpperCase();
  const byRegion: Record<string, string> = { NG: "ngn", ZA: "zar", IN: "inr", PH: "php", PK: "pkr", BD: "bdt", ID: "idr", MY: "myr", BR: "brl", MX: "mxn", GB: "gbp", AU: "aud", CA: "cad", DE: "eur", FR: "eur", ES: "eur", IT: "eur", NL: "eur", IE: "eur" };
  return (region && byRegion[region]) || "usd";
}

/* -------------------------------------------------------------- snapshot */

export interface MarketSnapshot {
  /** Price of 1 SOL in each currency code. Always includes "usd". */
  rates: Record<string, number>;
  /** 24h % change of SOL in each currency. */
  change24h: Record<string, number>;
  /** When CoinGecko last updated the price (ms). */
  updatedAt: number;
  /** When we fetched it (ms). */
  fetchedAt: number;
  source: string;
}

export function simplePricePath(codes: string[] = FIAT_CODES): string {
  return `/simple/price?ids=solana&vs_currencies=${codes.join(",")}&include_24hr_change=true&include_last_updated_at=true`;
}

export const MARKET_CHART_PATH = "/coins/solana/market_chart?vs_currency=usd&days=1";

const pos = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;

/** Validate a /simple/price response. Returns null when the USD price is missing or bogus. */
export function parseSimplePrice(json: unknown, now = Date.now()): MarketSnapshot | null {
  const sol = (json as { solana?: Record<string, unknown> } | null)?.solana;
  if (!sol || !pos(sol.usd)) return null;
  const rates: Record<string, number> = {};
  const change24h: Record<string, number> = {};
  for (const [k, v] of Object.entries(sol)) {
    if (/^[a-z]{3}$/.test(k) && pos(v)) rates[k] = v;
    const m = /^([a-z]{3})_24h_change$/.exec(k);
    if (m && typeof v === "number" && Number.isFinite(v)) change24h[m[1]] = v;
  }
  const upd = typeof sol.last_updated_at === "number" ? sol.last_updated_at * 1000 : now;
  return { rates, change24h, updatedAt: upd, fetchedAt: now, source: "CoinGecko" };
}

export interface PricePoint {
  t: number;
  usd: number;
}

/** Validate a /market_chart response and thin it to at most `max` evenly spaced points (keeps the last). */
export function parseMarketChart(json: unknown, max = 48): PricePoint[] {
  const raw = (json as { prices?: unknown } | null)?.prices;
  if (!Array.isArray(raw)) return [];
  const pts: PricePoint[] = [];
  for (const p of raw) if (Array.isArray(p) && typeof p[0] === "number" && pos(p[1])) pts.push({ t: p[0], usd: p[1] });
  pts.sort((a, b) => a.t - b.t);
  if (pts.length <= max) return pts;
  const out: PricePoint[] = [];
  const step = (pts.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(pts[Math.round(i * step)]);
  return out;
}

/* ------------------------------------------------------------ conversion */

/** How many units of `code` one US dollar buys, implied by SOL's price in both. null if unknown. */
export function fiatPerUsd(snap: Pick<MarketSnapshot, "rates"> | null, code: string): number | null {
  if (!snap || !pos(snap.rates.usd)) return null;
  if (code === "usd") return 1;
  const r = snap.rates[code];
  return pos(r) ? r / snap.rates.usd : null;
}

/** USD cents -> amount in `code` (not rounded). */
export function usdCentsToFiat(cents: number, snap: Pick<MarketSnapshot, "rates"> | null, code: string): number | null {
  const f = fiatPerUsd(snap, code);
  return f === null ? null : (cents / 100) * f;
}

/** Amount in `code` -> USD cents, rounded to the nearest cent. null if unknown or invalid. */
export function fiatToUsdCents(amount: number, snap: Pick<MarketSnapshot, "rates"> | null, code: string): number | null {
  const f = fiatPerUsd(snap, code);
  if (f === null || !Number.isFinite(amount) || amount < 0) return null;
  return Math.round((amount / f) * 100);
}

/** Parse what a person types ("5,000", "₦5000", "12.50") in `code`. Rejects more decimals than the currency uses. */
export function parseFiatInput(input: string, code: string): number | null {
  const s = input.replace(/[\s,_]/g, "").replace(/^[^\d.]+/, "");
  const dp = fiatInfo(code).decimals;
  const re = dp === 0 ? /^\d{1,12}$/ : /^\d{1,12}(\.\d{1,2})?$/;
  if (!re.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** "₦5,000", "$12.50", or compact "₦7.5M" for big numbers. */
export function formatFiat(amount: number | null, code: string, opts: { compact?: boolean; compactFrom?: number } = {}): string {
  if (amount === null || !Number.isFinite(amount)) return "…";
  const dp = fiatInfo(code).decimals;
  const compact = opts.compact && Math.abs(amount) >= (opts.compactFrom ?? 100_000);
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency: code.toUpperCase(),
      currencyDisplay: "narrowSymbol",
      notation: compact ? "compact" : "standard",
      minimumFractionDigits: compact ? 0 : dp,
      maximumFractionDigits: compact ? 1 : dp,
    }).format(amount);
  } catch {
    return `${code.toUpperCase()} ${amount.toFixed(dp)}`;
  }
}

/** Share of what is still needed that a gift covers, 0-100 (whole percent, at least 1 for any gift). */
export function sharePercent(giftCents: number, remainingCents: number): number {
  if (giftCents <= 0 || remainingCents <= 0) return 0;
  return Math.min(100, Math.max(1, Math.round((giftCents / remainingCents) * 100)));
}

/* ----------------------------------------------------------------- trend */

export interface Trend {
  first: number;
  last: number;
  min: number;
  max: number;
  /** % change first -> last. */
  changePct: number;
  direction: "up" | "down" | "flat";
}

export function trendOf(points: PricePoint[]): Trend | null {
  if (points.length < 2) return null;
  const vals = points.map((p) => p.usd);
  const first = vals[0];
  const last = vals[vals.length - 1];
  const changePct = ((last - first) / first) * 100;
  const direction = Math.abs(changePct) < 0.5 ? "flat" : changePct > 0 ? "up" : "down";
  return { first, last, min: Math.min(...vals), max: Math.max(...vals), changePct, direction };
}

/** A big daily move worth warning a newcomer about. */
export const BIG_MOVE_PCT = 7;

/** One plain-language sentence for a giver, no jargon. */
export function trendSentence(changePct: number, receiverFirstName: string): string {
  const pct = `${Math.abs(changePct).toFixed(1)}%`;
  if (Math.abs(changePct) < 0.5) return `SOL's price has barely moved today, so what ${receiverFirstName} gets is steady right now.`;
  const base =
    changePct < 0
      ? `SOL is ${pct} cheaper than this time yesterday, so the same amount sends a little more SOL today.`
      : `SOL is ${pct} pricier than this time yesterday, so the same amount sends a little less SOL today.`;
  return Math.abs(changePct) >= BIG_MOVE_PCT ? `${base} It's moving a lot today: ${receiverFirstName}'s gift can change in value before they cash out.` : base;
}

/** SVG path ("M x y L ...") for a sparkline inside a w x h box with `pad` px margin. */
export function sparklinePath(points: PricePoint[], w: number, h: number, pad = 2): string {
  if (points.length < 2) return "";
  const vals = points.map((p) => p.usd);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const t0 = points[0].t;
  const tSpan = points[points.length - 1].t - t0 || 1;
  return points
    .map((p, i) => {
      const x = pad + ((p.t - t0) / tSpan) * (w - 2 * pad);
      const y = pad + (1 - (p.usd - min) / span) * (h - 2 * pad);
      return `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
}

/* ------------------------------------------------- newcomer helpers (2026-12-03) */

/** Local value of a SOL amount given as lamports, at the SOL/USD price and the currency's $1 rate. */
export function lamportsToFiat(lamports: bigint | number, solUsd: number | null | undefined, perUsd: number | null | undefined): number | null {
  if (!solUsd || !perUsd || !Number.isFinite(solUsd) || !Number.isFinite(perUsd) || solUsd <= 0 || perUsd <= 0) return null;
  return (Number(lamports) / 1e9) * solUsd * perUsd;
}

/** A tiny amount (like a network fee) in plain words: "less than ₦1" / "less than $0.01" when it rounds to zero. */
export function formatTinyFiat(amount: number | null, code: string): string {
  if (amount === null || !Number.isFinite(amount)) return "…";
  const unit = fiatInfo(code).decimals === 0 ? 1 : 0.01;
  if (amount > 0 && amount < unit) return `less than ${formatFiat(unit, code)}`;
  return formatFiat(amount, code);
}

export type PriceState = "loading" | "ok" | "stale" | "down";
/** What the price banner should say: still loading, fine, last-known (stale) or unavailable (falls back to USD). */
export function priceState(hasData: boolean, stale: boolean, error: string | null): PriceState {
  if (hasData) return stale ? "stale" : "ok";
  return error ? "down" : "loading";
}
