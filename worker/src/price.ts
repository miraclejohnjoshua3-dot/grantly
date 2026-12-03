/**
 * SOL/USD price at a moment (the gift's block time), fetched by the Worker itself, never by the client.
 * Recent gifts (< 5 min) use spot price; older ones use Binance 1-minute candles, then CoinGecko's range API.
 */
import type { FetchLike } from "./jwt";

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
