/**
 * SOL/USD price at a moment (the gift's block time), fetched by the Worker itself, never by the client.
 * Recent gifts (< 5 min) use spot price; older ones use Binance 1-minute candles, then CoinGecko's range API.
 */
import type { FetchLike } from "./jwt";
import { coingeckoBase, coingeckoHeaders, type CoinGeckoPlan } from "./shared/localMoney";
import {
  checkTokenSafety,
  liquidityFromPools,
  onchainBase,
  parseSimpleTokenPrice,
  parseTokenInfo,
  parseTokenPools,
  parseTokensMulti,
  poolOhlcvPath,
  priceFromOhlcv,
  tokenInfoPath,
  tokenPoolsPath,
  tokenPricePath,
  tokensMultiPath,
  type SafetyResult,
  type TokenSecurity,
} from "./shared/onchain";
import { fxPerUsdAt, marketChartRangePath, nearestPrice } from "./shared/receipt";
import type { MintInfo } from "./solana";

export interface PricePoint {
  usd: number;
  source: string;
}

async function json(fetcher: FetchLike, url: string): Promise<unknown> {
  const r = await fetcher(url, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;

export async function solPriceAt(fetcher: FetchLike, unixSec: number, nowSec = Math.floor(Date.now() / 1000)): Promise<PricePoint> {
  const recent = nowSec - unixSec < 300;
  const attempts: [string, () => Promise<number | undefined>][] = [];
  if (recent) {
    attempts.push(["coingecko-spot", async () => ((await json(fetcher, "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd")) as { solana?: { usd?: number } }).solana?.usd]);
    attempts.push(["binance-spot", async () => Number(((await json(fetcher, "https://api.binance.com/api/v3/ticker/price?symbol=SOLUSDT")) as { price?: string }).price)]);
  }
  attempts.push([
    "binance-1m",
    async () => {
      const start = (unixSec - 60) * 1000;
      const rows = (await json(fetcher, `https://api.binance.com/api/v3/klines?symbol=SOLUSDT&interval=1m&startTime=${start}&limit=3`)) as (string | number)[][];
      // Candle containing the block time: [openTime, open, high, low, close, ...]
      const hit = rows.find((r) => Number(r[0]) <= unixSec * 1000 && unixSec * 1000 < Number(r[0]) + 60_000) ?? rows[0];
      return hit ? (Number(hit[1]) + Number(hit[4])) / 2 : undefined;
    },
  ]);
  attempts.push([
    "coingecko-range",
    async () => {
      const j = (await json(fetcher, `https://api.coingecko.com/api/v3/coins/solana/market_chart/range?vs_currency=usd&from=${unixSec - 900}&to=${unixSec + 900}`)) as { prices?: [number, number][] };
      const pts = j.prices ?? [];
      pts.sort((a, b) => Math.abs(a[0] - unixSec * 1000) - Math.abs(b[0] - unixSec * 1000));
      return pts[0]?.[1];
    },
  ]);
  for (const [source, f] of attempts) {
    try {
      const usd = await f();
      if (ok(usd)) return { usd, source };
    } catch {
      /* next source */
    }
  }
  throw new Error("No SOL price source available");
}

/* ------------------------------------------------- tokens + FX at a moment (added 2026-12-07) */



export interface CgAccess {
  plan: CoinGeckoPlan;
  /** Worker secret. Never logged or returned. */
  key?: string;
}

export function cgClient(fetcher: FetchLike, access: CgAccess) {
  const headers = coingeckoHeaders(access.plan, access.key);
  return {
    /** CoinGecko market API (/simple/price, /coins/...). */
    market: (path: string) => json2(fetcher, coingeckoBase(access.plan) + path, headers),
    /** CoinGecko on-chain API (GeckoTerminal public API when keyless). */
    onchain: (path: string) => json2(fetcher, onchainBase(access.plan) + path, access.plan === "public" ? { accept: "application/json" } : headers),
  };
}
export type CgClient = ReturnType<typeof cgClient>;

async function json2(fetcher: FetchLike, url: string, headers: Record<string, string>): Promise<unknown> {
  const r = await fetcher(url, { headers });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export interface TokenQuote {
  mint: string;
  symbol: string;
  decimals: number;
  unitUsd: number;
  source: string;
  safety: SafetyResult;
}

/**
 * Value an SPL token at a gift's block time and re-run the safety check server-side (a client can't skip it).
 * Price order: CoinGecko /coins/{id}/market_chart/range (when the token has a CoinGecko id) -> the deepest pool's
 * on-chain minute candle at the block time -> on-chain spot price (only for gifts under 5 minutes old).
 * Authorities come from the mint account on Solana itself when available (ground truth), else CoinGecko token info.
 */
export async function tokenQuoteAt(cg: CgClient, mint: string, unixSec: number, chainMint: MintInfo | null, nowSec = Math.floor(Date.now() / 1000)): Promise<TokenQuote> {
  const [multi, info, pools] = await Promise.all([
    cg.onchain(tokensMultiPath([mint])).then(parseTokensMulti).catch(() => []),
    cg.onchain(tokenInfoPath(mint)).then(parseTokenInfo).catch(() => null),
    cg.onchain(tokenPoolsPath(mint)).then((j) => parseTokenPools(j, mint)).catch(() => []),
  ]);
  const m = multi.find((x) => x.mint === mint) ?? null;
  const security: TokenSecurity | null = info || chainMint ? { mintAuthority: null, freezeAuthority: null, isHoneypot: null, holdersCount: null, top10Pct: null, gtScore: null, coingeckoId: null, ...(info ?? {}) } : null;
  if (security && chainMint) {
    security.freezeAuthority = chainMint.freezeAuthority ? "yes" : "no";
    security.mintAuthority = chainMint.mintAuthority ? "yes" : "no";
  }
  const coinId = m?.coingeckoId ?? info?.coingeckoId ?? null;
  let unitUsd: number | null = null;
  let source = "";
  if (coinId) {
    unitUsd = await cg.market(marketChartRangePath(coinId, "usd", unixSec)).then((j) => nearestPrice(j, unixSec)).catch(() => null);
    source = "coingecko-range";
  }
  if (!unitUsd && pools[0]) {
    unitUsd = await cg.onchain(poolOhlcvPath(pools[0].address, unixSec + 60, pools[0].side)).then((j) => priceFromOhlcv(j, unixSec)).catch(() => null);
    source = "geckoterminal-ohlcv";
  }
  if (!unitUsd && nowSec - unixSec < 300) {
    unitUsd = await cg.onchain(tokenPricePath(mint)).then((j) => parseSimpleTokenPrice(j, mint)).catch(() => null);
    source = "geckoterminal-spot";
  }
  const symbol = m?.symbol ?? "token";
  const decimals = chainMint?.decimals ?? m?.decimals ?? -1;
  const safety = checkTokenSafety({ mint, symbol, priceUsd: unitUsd ?? m?.priceUsd ?? null, liquidityUsd: liquidityFromPools(pools, m?.reserveUsd ?? null), security, tokenProgram: chainMint?.program });
  if (!unitUsd) return { mint, symbol, decimals, unitUsd: 0, source: "none", safety: { ...safety, ok: false, blocks: safety.blocks.length ? safety.blocks : [{ code: "no-price", text: "This token can't be safely valued at the time of the gift." }] } };
  return { mint, symbol, decimals, unitUsd, source, safety };
}

/** Units of each currency per USD at a moment (from SOL's CoinGecko price in both). Missing codes are left out. */
export async function fxAt(cg: CgClient, codes: string[], unixSec: number, nowSec = Math.floor(Date.now() / 1000)): Promise<{ rates: Record<string, number>; source: string }> {
  const want = [...new Set(codes.filter((c) => c && c !== "usd"))];
  const rates: Record<string, number> = {};
  if (!want.length) return { rates, source: "none" };
  if (nowSec - unixSec < 300) {
    try {
      const j = (await cg.market(`/simple/price?ids=solana&vs_currencies=usd,${want.join(",")}`)) as { solana?: Record<string, number> };
      for (const c of want) {
        const fx = fxPerUsdAt(j.solana?.[c] ?? null, j.solana?.usd ?? null);
        if (fx) rates[c] = fx;
      }
      if (Object.keys(rates).length === want.length) return { rates, source: "coingecko-spot" };
    } catch {
      /* fall through to range */
    }
  }
  const usd = await cg.market(marketChartRangePath("solana", "usd", unixSec)).then((j) => nearestPrice(j, unixSec)).catch(() => null);
  for (const c of want) {
    if (rates[c]) continue;
    const v = await cg.market(marketChartRangePath("solana", c, unixSec)).then((j) => nearestPrice(j, unixSec)).catch(() => null);
    const fx = fxPerUsdAt(v, usd);
    if (fx) rates[c] = fx;
  }
  return { rates, source: "coingecko-range" };
}
