/**
 * Gift receipts (built 2026-12-07): what a gift was worth in NGN and USD at the moment it landed on Solana.
 * Pure helpers shared by web and Worker. The Worker fetches prices for the transaction's block time from
 * CoinGecko (/coins/{id}/market_chart/range, and on-chain minute candles for tokens without a CoinGecko id)
 * and saves the receipt with the gift, so it never changes afterwards.
 */
import { lamportsToUsdCents } from "./solMath";
import { tokenUnitsToUsdCents } from "./onchain";
import { roundFiat } from "./wishGoal";

/** CoinGecko /coins/{id}/market_chart/range, ±`padSec` around a moment. Works keyless or with a key. */
export function marketChartRangePath(coinId: string, vs: string, unixSec: number, padSec = 900): string {
  return `/coins/${encodeURIComponent(coinId)}/market_chart/range?vs_currency=${vs}&from=${Math.floor(unixSec - padSec)}&to=${Math.ceil(unixSec + padSec)}`;
}

/** The price point nearest to `unixSec` from a market_chart(_range) response, if within `maxSkewSec`. */
export function nearestPrice(json: unknown, unixSec: number, maxSkewSec = 900): number | null {
  const raw = (json as { prices?: unknown } | null)?.prices;
  if (!Array.isArray(raw)) return null;
  let best: { d: number; v: number } | null = null;
  for (const p of raw) {
    if (!Array.isArray(p) || typeof p[0] !== "number" || typeof p[1] !== "number" || !(p[1] > 0)) continue;
    const d = Math.abs(p[0] / 1000 - unixSec);
    if (d <= maxSkewSec && (!best || d < best.d)) best = { d, v: p[1] };
  }
  return best?.v ?? null;
}

/** Units of `code` per USD at a moment, from SOL's price in both (CoinGecko range data). */
export function fxPerUsdAt(solInCode: number | null, solInUsd: number | null): number | null {
  if (!solInCode || !solInUsd || !(solInCode > 0) || !(solInUsd > 0)) return null;
  return solInCode / solInUsd;
}

export type ReceiptAsset =
  | { kind: "sol"; lamports: string }
  | { kind: "spl"; mint: string; symbol: string; decimals: number; units: string };

export interface GiftReceipt {
  asset: ReceiptAsset;
  /** Price of one SOL / one token in USD at the block time. */
  unitUsd: number;
  usdCents: number;
  /** Naira per USD at the block time (null when CoinGecko had no NGN rate then). */
  ngnPerUsd: number | null;
  ngn: number | null;
  /** The wish's own currency, when it isn't NGN or USD. */
  goal: { code: string; amount: number; fxPerUsd: number } | null;
  /** Block time (unix seconds): the moment the gift is valued at. */
  pricedAt: number;
  /** Where each price came from, e.g. "coingecko-range", "geckoterminal-ohlcv". */
  sources: { unit: string; fx: string | null };
}

export function buildReceipt(opts: {
  asset: ReceiptAsset;
  unitUsd: number;
  pricedAt: number;
  ngnPerUsd: number | null;
  goal?: { code: string; fxPerUsd: number | null } | null;
  sources: { unit: string; fx: string | null };
}): GiftReceipt {
  const usdCents =
    opts.asset.kind === "sol"
      ? lamportsToUsdCents(BigInt(opts.asset.lamports), opts.unitUsd)
      : tokenUnitsToUsdCents(BigInt(opts.asset.units), opts.unitUsd, opts.asset.decimals);
  // Local values come from the unrounded USD value (rounding to cents first would show ₦5,004 for a ₦5,000 gift).
  const usdExact =
    opts.asset.kind === "sol" ? (Number(opts.asset.lamports) / 1e9) * opts.unitUsd : (Number(opts.asset.units) / 10 ** opts.asset.decimals) * opts.unitUsd;
  const ngn = opts.ngnPerUsd && opts.ngnPerUsd > 0 ? roundFiat(usdExact * opts.ngnPerUsd, "ngn") : null;
  const g = opts.goal;
  const goal = g && g.code !== "usd" && g.code !== "ngn" && g.fxPerUsd && g.fxPerUsd > 0 ? { code: g.code, amount: roundFiat(usdExact * g.fxPerUsd, g.code), fxPerUsd: g.fxPerUsd } : null;
  return { asset: opts.asset, unitUsd: opts.unitUsd, usdCents, ngnPerUsd: opts.ngnPerUsd, ngn, goal, pricedAt: opts.pricedAt, sources: opts.sources };
}
