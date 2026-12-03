/**
 * Local Value (built 2026-12-03): the user's chosen currency + the live CoinGecko snapshot, shared app-wide.
 * One provider refreshes the snapshot every 60 s; every card reads from it (no per-card requests).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { fiatInfo, FIAT_CODES, fiatToUsdCents, guessFiat, usdCentsToFiat, type MarketSnapshot, type PricePoint } from "../shared/localMoney";
import { MarketClient } from "./market";
import { setPrimaryPriceSource } from "./price";

// Live build: CoinGecko's free keyless public API, called straight from the browser. No API key ever
// ships in the frontend. Optional VITE_MARKET_PROXY_URL points at a server-side proxy (holds the key) later.
export const market = new MarketClient({
  fetcher: (url, init) => fetch(url, init),
  storage: typeof localStorage === "undefined" ? null : localStorage,
  plan: "public",
  proxyUrl: import.meta.env.VITE_MARKET_PROXY_URL || "",
});

// The existing SOL/USD price (gift conversion, balances) now comes from the same cached CoinGecko call.
setPrimaryPriceSource(async () => {
  const f = await market.snapshot();
  return { usd: f.value.rates.usd, at: f.value.updatedAt, source: f.stale ? "CoinGecko (last known)" : "CoinGecko" };
});

const KEY = "grantly-fiat";

interface LocalValueState {
  fiat: string;
  setFiat: (c: string) => void;
  snap: MarketSnapshot | null;
  stale: boolean;
  error: string | null;
  /** True while a CoinGecko request is in flight. */
  loading: boolean;
  /** Ask CoinGecko again now (after a failure). */
  retry: () => void;
  /** USD cents -> amount in the chosen currency (null while loading/unavailable). */
  toLocal: (cents: number) => number | null;
  /** Amount in the chosen currency -> USD cents. */
  toUsdCents: (amount: number) => number | null;
}

const Ctx = createContext<LocalValueState | null>(null);

function initialFiat(): string {
  try {
    const s = localStorage.getItem(KEY);
    if (s && FIAT_CODES.includes(s)) return s;
  } catch {
    /* ignore */
  }
  return guessFiat(Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.language);
}

export function LocalValueProvider({ children }: { children: ReactNode }) {
  const [fiat, setFiatState] = useState(initialFiat);
  const [snap, setSnap] = useState<MarketSnapshot | null>(null);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    market
      .snapshot()
      .then((f) => {
        setSnap(f.value);
        setStale(f.stale);
        setError(null);
      })
      .catch((e: Error) => setError(e.message || "Prices unavailable"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  const value = useMemo<LocalValueState>(
    () => ({
      fiat,
      setFiat: (c) => {
        const code = fiatInfo(c).code;
        setFiatState(code);
        try {
          localStorage.setItem(KEY, code);
        } catch {
          /* ignore */
        }
      },
      snap,
      stale,
      error,
      loading,
      retry: load,
      toLocal: (cents) => usdCentsToFiat(cents, snap, fiat),
      toUsdCents: (amount) => fiatToUsdCents(amount, snap, fiat),
    }),
    [fiat, snap, stale, error, loading, load],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLocalValue(): LocalValueState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useLocalValue outside LocalValueProvider");
  return v;
}

/** 24h SOL price points for the give screen (cached 10 min). */
export function useSolTrend(): { points: PricePoint[] | null; error: string | null } {
  const [points, setPoints] = useState<PricePoint[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    market
      .chart24h()
      .then((f) => live && setPoints(f.value))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, []);
  return { points, error };
}
