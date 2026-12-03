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

export function PriceNote({ price, error }: { price: SolPrice | null; error?: string | null }) {
  if (error && !price) return <p className="help">{error}</p>;
  if (!price) return <p className="help">Loading price…</p>;
  return (
    <p className="help">
      1 SOL ≈ ${price.usd.toFixed(2)} · {timeAgo(price.at)} ago ·{" "}
      {price.source.startsWith("CoinGecko") ? <CgAttribution /> : <span className="cg-attr">{price.source}</span>}
    </p>
  );
}
