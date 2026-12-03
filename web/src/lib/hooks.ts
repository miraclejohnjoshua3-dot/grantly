import { useCallback, useEffect, useState } from "react";
import { getSolPrice, type SolPrice } from "./price";
import { getLamports } from "./solana";

/** Current SOL/USD price, refreshed every minute. */
export function usePrice(): { price: SolPrice | null; error: string | null; refresh: () => void } {
  const [price, setPrice] = useState<SolPrice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback((force = false) => {
    getSolPrice(force).then((p) => { setPrice(p); setError(null); }).catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    refresh();
    const t = setInterval(() => refresh(), 60_000);
    return () => clearInterval(t);
  }, [refresh]);
  return { price, error, refresh: () => refresh(true) };
}

/** On-chain SOL balance (lamports) of an address, read straight from the RPC. */
export function useBalance(address: string | null | undefined) {
  const [lamports, setLamports] = useState<bigint | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const refresh = useCallback(async () => {
    if (!address) return;
    setLoading(true);
    try {
      setLamports(await getLamports(address));
      setError(null);
    } catch {
      setError("Couldn't reach the Solana network to read your balance.");
    } finally {
      setLoading(false);
    }
  }, [address]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return { lamports, error, loading, refresh };
}
