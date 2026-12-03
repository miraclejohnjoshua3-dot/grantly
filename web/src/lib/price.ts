/**
 * SOL/USD price from free public sources, cached ~60s in memory and sessionStorage.
 * Order: CoinGecko simple/price -> Binance public ticker -> Jupiter price API.
 * The fetcher is injectable for tests.
 */
import { LIMITS } from "../shared/appConfig";

export interface SolPrice {
  usd: number;
  at: number; // ms
  source: string;
}

type Fetch = (url: string) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

const SOL_MINT = "So11111111111111111111111111111111111111112";

export const PRICE_SOURCES: { name: string; url: string; pick: (j: unknown) => number | undefined }[] = [
  {
    name: "CoinGecko",
    url: "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd",
    pick: (j) => (j as { solana?: { usd?: number } })?.solana?.usd,
  },
  {
    name: "Binance",
    url: "https://api.binance.com/api/v3/ticker/price?symbol=SOLUSDT",
    pick: (j) => Number((j as { price?: string })?.price),
  },
  {
    name: "Jupiter",
    url: `https://lite-api.jup.ag/price/v3?ids=${SOL_MINT}`,
    pick: (j) => {
      const r = (j as Record<string, { usdPrice?: number; price?: string }>)?.[SOL_MINT];
      return r?.usdPrice ?? (r?.price ? Number(r.price) : undefined);
    },
  },
];

export async function fetchSolPrice(fetcher: Fetch = (u) => fetch(u), skip: string[] = []): Promise<SolPrice> {
  for (const s of PRICE_SOURCES) {
    if (skip.includes(s.name)) continue;
    try {
      const r = await fetcher(s.url);
      if (!r.ok) continue;
      const usd = s.pick(await r.json());
      if (typeof usd === "number" && Number.isFinite(usd) && usd > 0) return { usd, at: Date.now(), source: s.name };
    } catch {
      /* try the next source */
    }
  }
  throw new Error("Could not load the SOL price. Check your connection and try again.");
}

/**
 * Optional primary source, set by the Local Value layer: CoinGecko's multi-currency snapshot (with the
 * app's demo key / proxy, caching and rate-limit backoff). When it fails, the public fallbacks above run
 * (CoinGecko is skipped there so a rate-limited CoinGecko isn't hit twice).
 */
let primary: (() => Promise<SolPrice>) | null = null;
export function setPrimaryPriceSource(fn: (() => Promise<SolPrice>) | null) {
  primary = fn;
}

let cache: SolPrice | null = null;
let inflight: Promise<SolPrice> | null = null;
const KEY = "grantly-sol-price";

export async function getSolPrice(force = false): Promise<SolPrice> {
  if (!cache) {
    try {
      const s = sessionStorage.getItem(KEY);
      if (s) cache = JSON.parse(s) as SolPrice;
    } catch {
      /* ignore */
    }
  }
  if (!force && cache && Date.now() - cache.at < LIMITS.PRICE_TTL_MS) return cache;
  inflight ??= (primary ? primary().catch(() => fetchSolPrice(undefined, ["CoinGecko"])) : fetchSolPrice())
    .then((p) => {
      cache = p;
      try {
        sessionStorage.setItem(KEY, JSON.stringify(p));
      } catch {
        /* ignore */
      }
      return p;
    })
    .finally(() => (inflight = null));
  return inflight;
}
