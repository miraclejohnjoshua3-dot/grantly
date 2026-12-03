/** Money display: USD value first (≈ $X.XX USDT), SOL amount underneath, with the price used. */
import { formatSol, lamportsToUsdCents } from "../shared/solMath";
import type { SolPrice } from "../lib/price";
import { timeAgo, usdFromCents } from "../lib/format";
import { useLocalValue } from "../lib/localValue";
import { formatFiat } from "../shared/localMoney";
import { CgAttribution } from "./LocalValue";

export function usdOf(lamports: bigint | null, price: SolPrice | null): string {
  if (lamports === null || !price) return "…";
  return usdFromCents(lamportsToUsdCents(lamports, price.usd));
}

export function UsdSol({ lamports, price, big = false }: { lamports: bigint | null; price: SolPrice | null; big?: boolean }) {
  return (
    <div className="usd-sol">
      <div className={big ? "balance-amount money num" : "money num"}>≈ ${usdOf(lamports, price)} <span className="unit">USDT</span></div>
      <div className="small muted num">{lamports === null ? "…" : formatSol(lamports)} SOL<LocalOf lamports={lamports} price={price} /></div>
    </div>
  );
}

/** " · ≈ ₦12,400" in the viewer's currency (nothing when it's USD). */
function LocalOf({ lamports, price }: { lamports: bigint | null; price: SolPrice | null }) {
  const { fiat, toLocal } = useLocalValue();
  if (fiat === "usd" || lamports === null || !price) return null;
  const v = toLocal(lamportsToUsdCents(lamports, price.usd));
  return v === null ? null : <> · ≈ {formatFiat(v, fiat)}</>;
}

/** Credit the source of a SOL/USD price: linked "Price data by CoinGecko", or the fallback's name (never mis-attributed). */
export function PriceSourceCredit({ source }: { source: string }) {
  return source.startsWith("CoinGecko") ? <CgAttribution /> : <span className="cg-attr">Price: {source}</span>;
}

export function PriceNote({ price, error, onRetry }: { price: SolPrice | null; error?: string | null; onRetry?: () => void }) {
  if (error && !price)
    return (
      <div className="help price-status" role="status">
        <span>Couldn't load the SOL price. Check your connection.</span>
        {onRetry && <button type="button" className="btn btn-sm" onClick={onRetry}>Retry</button>}
      </div>
    );
  if (!price) return <p className="help"><span className="spinner" aria-hidden="true" /> Loading the SOL price…</p>;
  return (
    <p className="help">
      1 SOL ≈ ${price.usd.toFixed(2)} · {timeAgo(price.at)} ago · <PriceSourceCredit source={price.source} />
    </p>
  );
}
