/**
 * "Pay with any Solana token" (built 2026-12-07 for the Long Tail entry). Pure helpers shared by web and Worker:
 * CoinGecko on-chain (GeckoTerminal) endpoint paths, response parsing, the token safety check, and token <-> USD math.
 *
 * Data source: CoinGecko API on-chain endpoints, network "solana":
 *   /onchain/networks/solana/tokens/multi/{addresses}     price_usd, decimals, symbol, total_reserve_in_usd (one call for a wallet)
 *   /onchain/networks/solana/tokens/{address}/info        mint_authority, freeze_authority, holders, is_honeypot, gt_score
 *   /onchain/networks/solana/tokens/{address}/pools       top pools with reserve_in_usd (liquidity)
 *   /onchain/simple/networks/solana/token_price/{addr}    spot token price (Worker, recent gifts)
 *   /onchain/networks/solana/pools/{pool}/ohlcv/minute    token price at a past minute (Worker, gift receipts)
 * With a key these go to api.coingecko.com (Demo) or pro-api.coingecko.com (Pro/Analyst) under /api/v3/onchain.
 * Keyless, the same paths (without "/onchain") are served by GeckoTerminal's public API, api.geckoterminal.com/api/v2,
 * which is CoinGecko's own on-chain API. Either way the UI credits "On-chain data provided by GeckoTerminal".
 */
import type { CoinGeckoPlan } from "./localMoney";

export const GECKOTERMINAL_ATTRIBUTION_URL = "https://www.geckoterminal.com?utm_source=grantly&utm_medium=referral";
export const COINGECKO_API_URL = "https://www.coingecko.com/en/api?utm_source=grantly&utm_medium=referral";

export const NETWORK = "solana";
/** SPL Token program (classic). Token-2022 mints are refused for now (transfer fees / hooks change what arrives). */
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EHFLe1hS8vdkh5x1hDf9H";
export const ASSOCIATED_TOKEN_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";

/** Well-known mints (mainnet). USDC/USDT issuers keep a freeze authority by regulation; see FREEZE_EXEMPT. */
export const MINTS = {
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  JUP: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
} as const;

/**
 * Regulated stablecoins whose issuer holds a freeze authority (Circle for USDC, Tether for USDT). The rule
 * "block an active freeze authority" would otherwise block the two most-used tokens for giving. Every other
 * token with an active freeze authority is blocked. Shown to the giver as a note, not hidden.
 */
export const FREEZE_EXEMPT: Record<string, string> = {
  [MINTS.USDC]: "USDC (Circle)",
  [MINTS.USDT]: "USDT (Tether)",
};

/* ---------------------------------------------------------------- access */

export function onchainBase(plan: CoinGeckoPlan): string {
  if (plan === "pro") return "https://pro-api.coingecko.com/api/v3/onchain";
  if (plan === "demo") return "https://api.coingecko.com/api/v3/onchain";
  return "https://api.geckoterminal.com/api/v2";
}

const ADDR_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isMint = (s: unknown): s is string => typeof s === "string" && ADDR_RE.test(s);

export const tokensMultiPath = (mints: string[]) => `/networks/${NETWORK}/tokens/multi/${mints.filter(isMint).slice(0, 30).join(",")}`;
export const tokenInfoPath = (mint: string) => `/networks/${NETWORK}/tokens/${mint}/info`;
export const tokenPoolsPath = (mint: string) => `/networks/${NETWORK}/tokens/${mint}/pools?page=1`;
export const tokenPricePath = (mint: string) => `/simple/networks/${NETWORK}/token_price/${mint}`;
export const poolOhlcvPath = (pool: string, beforeSec: number, tokenSide: "base" | "quote") =>
  `/networks/${NETWORK}/pools/${pool}/ohlcv/minute?aggregate=1&before_timestamp=${Math.floor(beforeSec)}&limit=10&currency=usd&token=${tokenSide}`;

/** Paths a client may ask the Worker's /v1/onchain proxy for (nothing else is forwarded). */
export function isAllowedOnchainPath(path: string): boolean {
  const a = "[1-9A-HJ-NP-Za-km-z]{32,44}";
  return [
    new RegExp(`^/networks/solana/tokens/multi/${a}(,${a}){0,29}$`),
    new RegExp(`^/networks/solana/tokens/${a}/info$`),
    new RegExp(`^/networks/solana/tokens/${a}/pools\\?page=1$`),
    new RegExp(`^/simple/networks/solana/token_price/${a}$`),
  ].some((re) => re.test(path));
}

/* --------------------------------------------------------------- parsing */

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
};
const posNum = (v: unknown): number | null => {
  const n = num(v);
  return n !== null && n > 0 ? n : null;
};

export interface TokenMarket {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  /** null when CoinGecko has no price for it. */
  priceUsd: number | null;
  /** Sum of liquidity across the token's pools, USD (null when unknown). */
  reserveUsd: number | null;
  coingeckoId: string | null;
  imageUrl: string | null;
}

interface JsonApi<T> {
  data?: T;
}
type Res = { id?: string; attributes?: Record<string, unknown>; relationships?: Record<string, { data?: { id?: string } }> };

/** /tokens/multi/{addresses} -> one entry per known token (unknown mints are simply absent). */
export function parseTokensMulti(json: unknown): TokenMarket[] {
  const data = (json as JsonApi<Res[]> | null)?.data;
  if (!Array.isArray(data)) return [];
  const out: TokenMarket[] = [];
  for (const d of data) {
    const a = d.attributes ?? {};
    const mint = String(a.address ?? "");
    const decimals = num(a.decimals);
    if (!isMint(mint) || decimals === null || decimals < 0 || decimals > 18) continue;
    out.push({
      mint,
      symbol: String(a.symbol ?? "").slice(0, 16) || "?",
      name: String(a.name ?? "").slice(0, 60),
      decimals,
      priceUsd: posNum(a.price_usd),
      reserveUsd: num(a.total_reserve_in_usd),
      coingeckoId: typeof a.coingecko_coin_id === "string" ? a.coingecko_coin_id : null,
      imageUrl: typeof a.image_url === "string" && /^https:\/\//.test(a.image_url) ? a.image_url : null,
    });
  }
  return out;
}

export interface TokenSecurity {
  /** "no" = renounced; "yes" = someone can still mint / freeze; null = not reported. */
  mintAuthority: "yes" | "no" | null;
  freezeAuthority: "yes" | "no" | null;
  isHoneypot: boolean | null;
  holdersCount: number | null;
  /** % of supply held by the 10 largest holders (Solana bucket "top_10"). */
  top10Pct: number | null;
  gtScore: number | null;
  coingeckoId: string | null;
}

const yesNo = (v: unknown): "yes" | "no" | null => {
  if (v === true) return "yes";
  if (v === false) return "no";
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase();
  if (s === "no" || s === "none" || s === "renounced" || s === "false") return "no";
  if (s === "" || s === "unknown") return null;
  return "yes"; // "yes", or an authority address
};

/** /tokens/{address}/info -> the safety-relevant fields. */
export function parseTokenInfo(json: unknown): TokenSecurity | null {
  const a = (json as JsonApi<Res> | null)?.data?.attributes;
  if (!a) return null;
  const holders = a.holders as { count?: unknown; distribution_percentage?: Record<string, unknown> } | undefined;
  const hp = a.is_honeypot;
  return {
    mintAuthority: yesNo(a.mint_authority),
    freezeAuthority: yesNo(a.freeze_authority),
    isHoneypot: hp === true || hp === "yes" ? true : hp === false || hp === "no" ? false : null,
    holdersCount: num(holders?.count),
    top10Pct: num(holders?.distribution_percentage?.top_10),
    gtScore: num(a.gt_score),
    coingeckoId: typeof a.coingecko_coin_id === "string" ? a.coingecko_coin_id : null,
  };
}

export interface PoolInfo {
  address: string;
  name: string;
  reserveUsd: number;
  /** Whether the token is the pool's base or quote token (for OHLCV). */
  side: "base" | "quote";
  priceUsd: number | null;
}

/** /tokens/{address}/pools -> pools sorted by liquidity (largest first). */
export function parseTokenPools(json: unknown, mint: string): PoolInfo[] {
  const data = (json as JsonApi<Res[]> | null)?.data;
  if (!Array.isArray(data)) return [];
  const out: PoolInfo[] = [];
  for (const d of data) {
    const a = d.attributes ?? {};
    const address = String(a.address ?? "");
    const reserve = num(a.reserve_in_usd);
    if (!isMint(address) || reserve === null) continue;
    const baseId = d.relationships?.base_token?.data?.id ?? "";
    const side = baseId === `${NETWORK}_${mint}` ? "base" : "quote";
    out.push({ address, name: String(a.name ?? ""), reserveUsd: reserve, side, priceUsd: posNum(side === "base" ? a.base_token_price_usd : a.quote_token_price_usd) });
  }
  return out.sort((x, y) => y.reserveUsd - x.reserveUsd);
}

/** /simple/networks/solana/token_price/{addr} -> USD price (null when missing). */
export function parseSimpleTokenPrice(json: unknown, mint: string): number | null {
  const prices = (json as JsonApi<Res> | null)?.data?.attributes?.token_prices as Record<string, unknown> | undefined;
  if (!prices) return null;
  return posNum(prices[mint] ?? prices[mint.toLowerCase()]);
}

/** /pools/{pool}/ohlcv/minute -> close price of the candle nearest to `unixSec` (within 10 minutes). */
export function priceFromOhlcv(json: unknown, unixSec: number): number | null {
  const list = (json as JsonApi<{ attributes?: { ohlcv_list?: unknown } }> | null)?.data?.attributes?.ohlcv_list;
  if (!Array.isArray(list)) return null;
  let best: { d: number; px: number } | null = null;
  for (const row of list) {
    if (!Array.isArray(row)) continue;
    const t = num(row[0]);
    const close = posNum(row[4]);
    if (t === null || close === null) continue;
    const d = Math.abs(t - unixSec);
    if (d <= 600 && (!best || d < best.d)) best = { d, px: close };
  }
  return best?.px ?? null;
}

/* ----------------------------------------------------------- safety check */

/** Liquidity below this (USD, across the top pools) is blocked: a price that thin can't be trusted. */
export const MIN_LIQUIDITY_USD = 10_000;
/** Top-10 holders above this share of supply gets a plain warning (not a block). */
export const CONCENTRATION_WARN_PCT = 50;

export type SafetyCode = "no-price" | "low-liquidity" | "freeze-authority" | "honeypot" | "token-2022" | "unknown-token";

export interface SafetyResult {
  ok: boolean;
  /** Why it is blocked, in plain words (first reason shown first). */
  blocks: { code: SafetyCode; text: string }[];
  /** Things a giver should know that don't block the gift. */
  notes: string[];
  liquidityUsd: number | null;
}

export interface SafetyInput {
  mint: string;
  symbol: string;
  priceUsd: number | null;
  /** Liquidity from the top pools (preferred) or total_reserve_in_usd. */
  liquidityUsd: number | null;
  security: TokenSecurity | null;
  tokenProgram?: string;
}

const fmtUsd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/**
 * The rules (same in the app and the Worker):
 *  1. No CoinGecko price            -> blocked: "This token can't be safely valued."
 *  2. Liquidity under $10,000       -> blocked: too thin to price fairly or for the receiver to sell.
 *  3. Active freeze authority       -> blocked (except the regulated stablecoins in FREEZE_EXEMPT, noted instead).
 *  4. Flagged as a honeypot         -> blocked.
 *  5. Token-2022 mint               -> blocked for now (transfer fees/hooks).
 *  Mint authority still active and top-10 holders > 50% are explained as notes.
 */
export function checkTokenSafety(t: SafetyInput): SafetyResult {
  const blocks: SafetyResult["blocks"] = [];
  const notes: string[] = [];
  const s = t.security;
  if (!isMint(t.mint)) blocks.push({ code: "unknown-token", text: "This isn't a token Grantly recognises." });
  if (t.tokenProgram && t.tokenProgram !== TOKEN_PROGRAM)
    blocks.push({ code: "token-2022", text: `${t.symbol} uses a newer token type Grantly can't send safely yet.` });
  if (!(t.priceUsd && t.priceUsd > 0))
    blocks.push({ code: "no-price", text: `This token can't be safely valued. CoinGecko has no live price for ${t.symbol}, so we can't tell how much your gift is worth.` });
  if (t.liquidityUsd === null || t.liquidityUsd < MIN_LIQUIDITY_USD)
    blocks.push({
      code: "low-liquidity",
      text: `This token can't be safely valued. Only ${t.liquidityUsd === null ? "an unknown amount" : fmtUsd(Math.max(0, t.liquidityUsd))} is available to trade it (we need at least ${fmtUsd(MIN_LIQUIDITY_USD)}), so its price could be wrong and the receiver may not be able to sell it.`,
    });
  if (s?.freezeAuthority === "yes") {
    if (FREEZE_EXEMPT[t.mint]) notes.push(`${FREEZE_EXEMPT[t.mint]} can be frozen by its issuer, as regulated stablecoins can. Grantly allows it.`);
    else blocks.push({ code: "freeze-authority", text: `Someone can still freeze ${t.symbol}, which could lock the receiver's gift. Grantly blocks tokens like this.` });
  }
  if (s?.isHoneypot === true) blocks.push({ code: "honeypot", text: `${t.symbol} is flagged as a token that can't be sold. Grantly blocks it.` });
  if (s?.mintAuthority === "yes" && !FREEZE_EXEMPT[t.mint]) notes.push(`More ${t.symbol} can still be created, so its price can drop.`);
  if (s?.top10Pct !== null && s?.top10Pct !== undefined && s.top10Pct > CONCENTRATION_WARN_PCT)
    notes.push(`The 10 largest holders own ${Math.round(s.top10Pct)}% of ${t.symbol}. Big sales by a few wallets can move its price.`);
  if (!s) notes.push("Token details weren't available, so only the price and liquidity were checked.");
  // Say "This token can't be safely valued." once, on the first reason that uses it.
  const lead = "This token can't be safely valued. ";
  let seen = false;
  for (const b of blocks) {
    if (!b.text.startsWith(lead)) continue;
    if (seen) b.text = b.text.slice(lead.length);
    seen = true;
  }
  return { ok: blocks.length === 0, blocks, notes, liquidityUsd: t.liquidityUsd };
}

/** Liquidity used for the check: the top 5 pools' reserves (what a receiver could actually sell into). */
export function liquidityFromPools(pools: PoolInfo[], fallback: number | null = null): number | null {
  if (!pools.length) return fallback;
  return pools.slice(0, 5).reduce((s, p) => s + Math.max(0, p.reserveUsd), 0);
}

/* ------------------------------------------------------------ token math */

/** USD cents -> token base units at `priceUsd` per whole token. Rounds down (never overspends). */
export function usdCentsToTokenUnits(cents: number, priceUsd: number, decimals: number): bigint {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error("bad cents");
  if (!(priceUsd > 0) || !Number.isFinite(priceUsd)) throw new Error("bad price");
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) throw new Error("bad decimals");
  // units = cents/100 / price * 10^dec. Price in 1e-12 USD steps keeps sub-cent memecoin prices exact enough.
  const pricePico = BigInt(Math.round(priceUsd * 1e12));
  if (pricePico <= 0n) throw new Error("price too small");
  return (BigInt(cents) * 10n ** BigInt(decimals) * 10_000_000_000n) / pricePico;
}

/** Token base units -> USD cents at `priceUsd`, rounded to the nearest cent. */
export function tokenUnitsToUsdCents(units: bigint, priceUsd: number, decimals: number): number {
  if (units < 0n) throw new Error("negative units");
  if (!(priceUsd > 0) || !Number.isFinite(priceUsd)) throw new Error("bad price");
  const pricePico = BigInt(Math.round(priceUsd * 1e12));
  const den = 10n ** BigInt(decimals) * 10_000_000_000n;
  return Number((units * pricePico + den / 2n) / den);
}

/** "1,234,567.89" style token amount with up to `dp` decimals (trailing zeros trimmed). */
export function formatTokenAmount(units: bigint, decimals: number, dp = 4): string {
  const base = 10n ** BigInt(decimals);
  const whole = units / base;
  let frac = decimals ? (units % base).toString().padStart(decimals, "0").slice(0, dp) : "";
  frac = frac.replace(/0+$/, "");
  const w = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac ? `${w}.${frac}` : w;
}

/** One-time rent for a new token account (165 bytes) on mainnet, used only when RPC can't say. */
export const TOKEN_ACCOUNT_RENT_FALLBACK = 2_039_280n;

export interface TokenSendPlan {
  ok: boolean;
  reason?: "amount-too-small" | "not-enough-token" | "not-enough-sol";
  /** SOL the giver pays: network fee + (if the receiver has no account for this token yet) its one-time rent. */
  solCost: bigint;
  needsAccount: boolean;
}

/**
 * Checks a token gift before signing. The giver pays the fee and, for a receiver who never held this token,
 * the one-time rent to open their token account; the giver's SOL account keeps its rent-exempt reserve.
 */
export function planTokenTransfer(o: { tokenBalance: bigint; amount: bigint; solBalance: bigint; receiverHasAccount: boolean; fee: bigint; accountRent: bigint; reserve: bigint }): TokenSendPlan {
  const needsAccount = !o.receiverHasAccount;
  const solCost = o.fee + (needsAccount ? o.accountRent : 0n);
  const base = { solCost, needsAccount };
  if (o.amount <= 0n) return { ok: false, reason: "amount-too-small", ...base };
  if (o.amount > o.tokenBalance) return { ok: false, reason: "not-enough-token", ...base };
  if (o.solBalance < solCost + o.reserve) return { ok: false, reason: "not-enough-sol", ...base };
  return { ok: true, ...base };
}

/** SPL Token `transferChecked` instruction data: [12, amount u64 little-endian, decimals u8]. */
export function transferCheckedData(amount: bigint, decimals: number): Uint8Array {
  if (amount <= 0n || amount >= 1n << 64n) throw new Error("bad amount");
  const d = new Uint8Array(10);
  d[0] = 12;
  let a = amount;
  for (let i = 1; i <= 8; i++) {
    d[i] = Number(a & 0xffn);
    a >>= 8n;
  }
  d[9] = decimals;
  return d;
}

