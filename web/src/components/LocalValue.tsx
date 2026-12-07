/** Local Value UI (built 2026-12-03): amounts in the user's own currency, the currency picker, and the 24h SOL trend. All prices from CoinGecko. */
import { useState } from "react";
import { useLocalValue, useSolTrend } from "../lib/localValue";
import { BIG_MOVE_PCT, COINGECKO_ATTRIBUTION_URL, FIATS, fiatInfo, fiatPerUsd, formatFiat, priceState, sparklinePath, trendOf } from "../shared/localMoney";
import { timeAgo } from "../lib/format";
import { APP_NAME } from "../config";
import { COINGECKO_API_URL, GECKOTERMINAL_ATTRIBUTION_URL } from "../shared/onchain";
import { wishProgress, type WishMoney } from "../shared/wishGoal";
import { IconCheck, IconGlobe } from "./Icons";

/** "Price data by CoinGecko" (text attribution per CoinGecko's attribution guide). */
export function CgAttribution({ className = "", prefix }: { className?: string; prefix?: string }) {
  return (
    <span className={`cg-attr ${className}`}>
      {prefix ? `${prefix} · ` : ""}Price data by{" "}
      <a href={COINGECKO_ATTRIBUTION_URL} target="_blank" rel="noopener noreferrer">CoinGecko</a>
    </span>
  );
}

/** Header tagline: "Grantly · Powered by CoinGecko API" (text attribution per CoinGecko's guide; no partnership claim). */
export function PoweredByCoinGecko({ className = "" }: { className?: string }) {
  return (
    <span className={`cg-tagline ${className}`}>
      {APP_NAME} · Powered by{" "}
      <a href={COINGECKO_API_URL} target="_blank" rel="noopener noreferrer">CoinGecko API</a>
    </span>
  );
}

/** "On-chain data provided by GeckoTerminal": shown wherever token prices, liquidity or token safety appear. */
export function GtAttribution({ className = "" }: { className?: string }) {
  return (
    <span className={`cg-attr ${className}`}>
      On-chain data provided by{" "}
      <a href={GECKOTERMINAL_ATTRIBUTION_URL} target="_blank" rel="noopener noreferrer">GeckoTerminal</a>
    </span>
  );
}

/**
 * Naira-first progress (2026-12-07). The wish's own ask ("₦86,400 of ₦120,000") and, when the viewer uses another
 * currency, the same numbers converted live with CoinGecko ("≈ R1,043 of R1,449 in ZAR").
 */
export function WishProgressLines({ wish }: { wish: WishMoney }) {
  const { fiat, snap } = useLocalValue();
  const pr = wishProgress(wish, snap, fiat);
  const g = pr.goal;
  const big = Math.abs(g.amount) >= 100_000;
  const o = { compact: big, compactFrom: big ? 1_000 : 100_000 };
  return (
    <>
      {!g.legacy && (
        <div className="goal-line small">
          <strong className="num">{formatFiat(g.raised, g.code, o)}</strong> <span className="muted">of</span>{" "}
          <span className="num">{formatFiat(g.amount, g.code, o)}</span>
          <span className="muted"> · asked in {g.code.toUpperCase()}</span>
        </div>
      )}
      {pr.viewer && fiat !== g.code && (fiat !== "usd" || !g.legacy) && (
        <div className="local-line small">
          ≈ <strong className="num">{formatFiat(pr.viewer.raised, fiat, { compact: true, compactFrom: pr.viewer.goal >= 100_000 ? 1_000 : 100_000 })}</strong> <span className="muted">of</span>{" "}
          <span className="num">{formatFiat(pr.viewer.goal, fiat, { compact: true, compactFrom: pr.viewer.goal >= 100_000 ? 1_000 : 100_000 })}</span>
          <span className="muted"> in {fiat.toUpperCase()}</span>
        </div>
      )}
    </>
  );
}

/**
 * Price health in plain words, with a retry. Shows nothing when prices are fresh. When CoinGecko is
 * unreachable, says amounts fall back to US dollars (giving still works); when only a last-known price is
 * available, says how old it is.
 */
export function PriceStatus({ className = "" }: { className?: string }) {
  const { snap, stale, error, loading, retry, fiat } = useLocalValue();
  const state = priceState(!!snap, stale, error);
  if (state === "ok" || state === "loading") return null;
  if (state === "stale")
    return (
      <p className={`price-status small ${className}`} role="status">
        Showing the last known price from {timeAgo(snap?.fetchedAt)} ago.{" "}
        <button type="button" className="link-btn" onClick={retry} disabled={loading}>{loading ? "Checking…" : "Refresh"}</button>
      </p>
    );
  return (
    <div className={`alert alert-warn small price-status ${className}`} role="status">
      <span>Live prices are unavailable right now{fiat !== "usd" ? `, so amounts show in US dollars instead of ${fiat.toUpperCase()}` : ""}.</span>
      <button type="button" className="btn btn-sm" onClick={retry} disabled={loading}>{loading ? <span className="spinner" aria-hidden="true" /> : null} Retry</button>
    </div>
  );
}

/** "≈ ₦7,500" for a USD-cents amount in the chosen currency. Renders nothing when the currency is USD or prices are unavailable. */
export function LocalAmount({ cents, compact = false }: { cents: number; compact?: boolean }) {
  const { fiat, toLocal } = useLocalValue();
  if (fiat === "usd") return null;
  const v = toLocal(cents);
  if (v === null) return null;
  return <span className="num">{formatFiat(v, fiat, { compact })}</span>;
}

/** Wish progress in the viewer's own currency: "≈ ₦4.98M of ₦8.15M in your money". */
export function LocalProgress({ raisedCents, neededCents }: { raisedCents: number; neededCents: number }) {
  const { fiat, toLocal } = useLocalValue();
  if (fiat === "usd") return null;
  const r = toLocal(raisedCents);
  const n = toLocal(neededCents);
  if (r === null || n === null) return null;
  // Same style for both numbers: compact when the goal is large ("₦70.5K of ₦115.3K"), else full.
  const o = { compact: true, compactFrom: Math.abs(n) >= 100_000 ? 1_000 : 100_000 };
  return (
    <div className="local-line small">
      ≈ <strong className="num">{formatFiat(r, fiat, o)}</strong> <span className="muted">of</span>{" "}
      <span className="num">{formatFiat(n, fiat, o)}</span>
    </div>
  );
}

export function CurrencyButton({ className = "" }: { className?: string }) {
  const { fiat } = useLocalValue();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`chip chip-btn ${className}`} onClick={() => setOpen(true)} aria-label={`Show amounts in: ${fiatInfo(fiat).name}. Change currency`}>
        <IconGlobe size={14} /> {fiat.toUpperCase()}
      </button>
      {open && <CurrencySheet onClose={() => setOpen(false)} />}
    </>
  );
}

export function CurrencySheet({ onClose }: { onClose: () => void }) {
  const { fiat, setFiat, snap } = useLocalValue();
  return (
    <div className="sheet-backdrop" onClick={onClose} style={{ zIndex: 70 }}>
      <div className="sheet stack" role="dialog" aria-labelledby="cur-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        <h2 id="cur-title">Currency</h2>
        <div className="cur-list" role="radiogroup">
          {FIATS.map((f) => {
            const per = fiatPerUsd(snap, f.code);
            return (
              <button key={f.code} type="button" role="radio" aria-checked={f.code === fiat} className="cur-item" onClick={() => { setFiat(f.code); onClose(); }}>
                <span className="cur-code num">{f.code.toUpperCase()}</span>
                <span className="cur-name">{f.name}</span>
                <span className="cur-rate small muted num">{per && f.code !== "usd" ? `$1 ≈ ${formatFiat(per, f.code)}` : ""}</span>
                {f.code === fiat && <IconCheck size={18} />}
              </button>
            );
          })}
        </div>
        <p className="help center"><CgAttribution /></p>
      </div>
    </div>
  );
}

/** 24h SOL price sparkline (in the viewer's currency). One short note only on a big (>= 7%) daily move. */
export function SolTrend() {
  const { fiat, snap } = useLocalValue();
  const { points, error } = useSolTrend();
  const per = fiatPerUsd(snap, fiat) ?? 1;
  const code = fiatPerUsd(snap, fiat) ? fiat : "usd";
  const t = points ? trendOf(points) : null;
  // Prefer CoinGecko's own 24h change for the chosen currency (includes FX); else the chart's.
  const change = snap?.change24h[code] ?? t?.changePct ?? null;
  if (error && !points) return null; // trend is optional; giving never depends on it
  const W = 280;
  const H = 56;
  const dir = change === null ? "flat" : Math.abs(change) < 0.5 ? "flat" : change > 0 ? "up" : "down";
  return (
    <div className="trend card-flat" aria-busy={!points}>
      <div className="trend-head">
        <span className="label-sm">SOL · 24h</span>
        {change !== null && (
          <span className={`chip trend-chip trend-${dir}`}>{change > 0 ? "▲" : change < 0 ? "▼" : "•"} {Math.abs(change).toFixed(1)}%</span>
        )}
      </div>
      {points && t ? (
        <>
          <svg className={`sparkline trend-${dir}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`SOL price over 24 hours, from ${formatFiat(t.first * per, code)} to ${formatFiat(t.last * per, code)}`}>
            <path d={sparklinePath(points, W, H, 3)} />
          </svg>
          <div className="trend-range small muted num">
            <span>Low {formatFiat(t.min * per, code)}</span>
            <span>Now {formatFiat(t.last * per, code)}</span>
            <span>High {formatFiat(t.max * per, code)}</span>
          </div>
        </>
      ) : (
        <div className="sk" style={{ height: H, borderRadius: 8 }} />
      )}
      {change !== null && Math.abs(change) >= BIG_MOVE_PCT && <p className="small warn-text" style={{ margin: 0 }}>Volatile today · gift value may shift</p>}
    </div>
  );
}
