/** Small shared UI pieces. */
import { useEffect, useState, type ReactNode } from "react";
import { BADGES, RANKS, rankForCents, nextRank, type RankTier } from "../shared/appConfig";
import { useReducedMotion } from "../lib/motion";
import { ENCOURAGEMENTS, shuffled } from "../lib/words";
import { usdFromCents } from "../lib/format";
import { AWARDS } from "../lib/awards";
import { useVerified } from "../lib/userFlags";

export function Avatar({ name, url, size = 44 }: { name?: string | null; url?: string | null; size?: number }) {
  const initials = (name ?? "?")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  return (
    <div className="avatar" style={{ ["--size" as string]: `${size}px` }}>
      {url ? <img src={url} alt="" loading="lazy" decoding="async" /> : <span aria-hidden="true">{initials || "?"}</span>}
    </div>
  );
}

/** Original rank glyphs drawn on a 24px grid. */
export function RankIcon({ icon, className }: { icon: RankTier["icon"]; className?: string }) {
  const common = { viewBox: "0 0 24 24", className, fill: "currentColor", "aria-hidden": true } as const;
  switch (icon) {
    case "seed":
      return (<svg {...common}><path d="M12 21v-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><path d="M12 14C12 9 8 6 4 6c0 5 3.5 8 8 8zm0-2c0-4 3-7 8-7 0 4-3 7-8 7z" /></svg>);
    case "spark":
      return (<svg {...common}><path d="M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2z" /></svg>);
    case "heart":
      return (<svg {...common}><path d="M12 21s-7.6-4.6-9.7-9.6A5.3 5.3 0 0 1 12 6.9a5.3 5.3 0 0 1 9.7 4.5C19.6 16.4 12 21 12 21z" /></svg>);
    case "shield":
      return (<svg {...common}><path d="M12 2 4 5.5V12c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10V5.5z" /></svg>);
    case "gem":
      return (<svg {...common}><path d="M6 3h12l4 6-10 13L2 9zm-1.2 6h14.4L12 18.5z" fillRule="evenodd" /></svg>);
    case "crown":
      return (<svg {...common}><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" /></svg>);
  }
}

export function RankChip({ rankId, cents, large = false }: { rankId?: string | null; cents?: number; large?: boolean }) {
  const r = cents !== undefined ? rankForCents(cents) : RANKS.find((x) => x.id === rankId) ?? RANKS[0];
  return (
    <span className={`rank-chip ${large ? "lg" : ""}`} style={{ ["--rank-color" as string]: r.color }} title={`${r.name} giver`}>
      <RankIcon icon={r.icon} />
      {r.name}
    </span>
  );
}

export function RankProgress({ cents }: { cents: number }) {
  const cur = rankForCents(cents);
  const nxt = nextRank(cents);
  if (!nxt) return <p className="small muted">Highest rank reached. Thank you for everything you give.</p>;
  const from = cur.minUsdt * 100;
  const pct = Math.min(1, (cents - from) / (nxt.minUsdt * 100 - from));
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row small">
        <span className="muted">Next rank</span>
        <RankChip rankId={nxt.id} />
        <span className="spacer" />
        <span className="num muted">${usdFromCents(nxt.minUsdt * 100 - cents)} to go</span>
      </div>
      <ProgressBar value={pct} label={`Progress to ${nxt.name}`} />
    </div>
  );
}

export function ProgressBar({ value, pending = 0, label }: { value: number; pending?: number; label: string }) {
  const v = Math.max(0, Math.min(1, value));
  const p = Math.max(0, Math.min(1 - v, pending));
  return (
    <div className="progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)} style={{ position: "relative" }}>
      <div className="progress-fill progress-pending" style={{ position: "absolute", inset: 0, transform: `scaleX(${v + p})` }} />
      <div className="progress-fill" style={{ position: "absolute", inset: 0, transform: `scaleX(${v})` }} />
    </div>
  );
}

export function BadgeGrid({ earned, showLocked = true }: { earned: string[]; showLocked?: boolean }) {
  const list = showLocked ? BADGES : BADGES.filter((b) => earned.includes(b.id));
  return (
    <div className="badge-grid">
      {list.map((b) => {
        const has = earned.includes(b.id);
        return (
          <div key={b.id} className={`badge ${has ? "" : "locked"}`} title={b.description}>
            <span className="emoji" aria-hidden="true">{b.emoji}</span>
            <strong>{b.name}</strong>
            <span className="small muted">{has ? b.description : `Locked · ${b.description}`}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Rotating, gentle encouragement line. Static for reduced-motion users. */
export function Encourage({ lines = ENCOURAGEMENTS, interval = 6000 }: { lines?: string[]; interval?: number }) {
  const reduced = useReducedMotion();
  const [order] = useState(() => shuffled(lines));
  const [i, setI] = useState(0);
  useEffect(() => {
    if (reduced) return;
    const t = setInterval(() => setI((x) => (x + 1) % order.length), interval);
    return () => clearInterval(t);
  }, [reduced, order.length, interval]);
  return (
    <div className="encourage" aria-live="off">
      <span aria-hidden="true">✦</span>
      <span key={i} className="encourage-text">{order[i]}</span>
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-art" aria-hidden="true">{icon}</div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return <span className="spinner" role="status" aria-label={label} />;
}

export function Toast({ message, onDone }: { message: string | null; onDone: () => void }) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onDone, 2600);
    return () => clearTimeout(t);
  }, [message, onDone]);
  return message ? <div className="toast" role="status">{message}</div> : null;
}

/** Verified tick (granted only by Grantly admins). Original scalloped-seal glyph. */
export function VerifiedTick({ size = 18, title = "Verified by Grantly" }: { size?: number; title?: string }) {
  return (
    <svg className="verified-tick" width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={title}>
      <title>{title}</title>
      <path fill="var(--verified)" d="M12 1.5l2.4 1.9 3-.3 1 2.9 2.7 1.4-.6 3 1.5 2.6-2.1 2.2.1 3.1-3 .8-1.6 2.6-2.9-1.1L12 22.5l-2.5-1.9-2.9 1.1L5 19.1l-3-.8.1-3.1L0 13l1.5-2.6-.6-3 2.7-1.4 1-2.9 3 .3z" />
      <path d="M7.5 12.3l3 3 6-6.3" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Shows the tick for a user id when their profile is verified. */
export function VerifiedFor({ uid, size }: { uid?: string | null; size?: number }) {
  const v = useVerified(uid);
  return v ? <VerifiedTick size={size} /> : null;
}

export function AwardGrid({ ids }: { ids: string[] }) {
  const list = AWARDS.filter((a) => ids.includes(a.id));
  if (list.length === 0) return null;
  return (
    <div className="badge-grid">
      {list.map((a) => (
        <div key={a.id} className="badge award" title={a.description}>
          <span className="emoji" aria-hidden="true">{a.emoji}</span>
          <strong>{a.name}</strong>
          <span className="small muted">{a.description}</span>
        </div>
      ))}
    </div>
  );
}
