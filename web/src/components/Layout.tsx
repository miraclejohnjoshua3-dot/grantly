import { collection, doc, limit, onSnapshot, query, where } from "firebase/firestore";
import { signOut } from "firebase/auth";
import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { APP_NAME, LEADERBOARD } from "../shared/appConfig";
import { auth, db } from "../firebase";
import { useAuth } from "../lib/auth";
import { usdFromCents } from "../lib/format";
import { api, pendingGifts, removePendingGift } from "../lib/api";
import { WORKER_URL } from "../config";
import { Avatar, Encourage, RankChip } from "./Bits";
import { IconAdmin, IconBack, IconBell, IconHome, IconLogout, IconPlus, IconTrophy, IconUser, IconWallet } from "./Icons";
import { LogoMark, Wordmark } from "./Logo";
import { ThemeToggle } from "../lib/theme";
import { PoweredByCoinGecko } from "./LocalValue";
import { Sk } from "./Skeleton";

function useUnread(uid: string | undefined): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!uid) return;
    const q = query(collection(db, "users", uid, "notifications"), where("read", "==", false), limit(20));
    return onSnapshot(q, (s) => setN(s.size), () => setN(0));
  }, [uid]);
  return n;
}

export function TopBar({ title, back, right, children }: { title: ReactNode; back?: boolean; right?: ReactNode; children?: ReactNode }) {
  const nav = useNavigate();
  return (
    <header className="topbar-wrap" style={{ position: "sticky", top: 0, zIndex: 20 }}>
      <div className="topbar">
        {back && (
          <button className="icon-btn" aria-label="Back" onClick={() => (history.length > 1 ? nav(-1) : nav("/home"))}>
            <IconBack />
          </button>
        )}
        <div className="topbar-title">
          <h1 className="display">{title}</h1>
          <PoweredByCoinGecko />
        </div>
        <span className="spacer" />
        {right}
        <ThemeToggle />
      </div>
      {children}
    </header>
  );
}

/** Gifts sent but not yet recorded (tab closed, offline) are re-submitted once per visit. */
function useRetryPendingGifts(uid: string | undefined) {
  useEffect(() => {
    if (!uid || !WORKER_URL) return; // nothing to retry against until the verifier is deployed
    for (const g of pendingGifts()) {
      api
        .submitGift(g.postId, g.signature)
        .then((r) => r.status === "recorded" && removePendingGift(g.signature))
        .catch((e: { code?: string }) => {
          // Permanent rejections (already recorded, not a valid gift) are dropped; network errors retried next visit.
          if (["400", "403", "404", "409", "422"].includes(String(e.code)) || Date.now() - g.at > 7 * 86_400_000) removePendingGift(g.signature);
        });
    }
  }, [uid]);
}

export function Layout() {
  const { user, profile, isAdmin } = useAuth();
  useRetryPendingGifts(profile ? user?.uid : undefined);
  const unread = useUnread(user?.uid);
  const me = `/u/${user?.uid ?? ""}`;
  const items: { to: string; label: string; short?: string; icon: ReactNode; badge?: number }[] = [
    { to: "/home", label: "Home", icon: <IconHome /> },
    { to: "/top", label: "Top givers", icon: <IconTrophy /> },
    { to: "/notifications", label: "Notifications", short: "Alerts", icon: <IconBell />, badge: unread },
    { to: "/wallet", label: "Wallet", icon: <IconWallet /> },
    { to: me, label: "Profile", icon: <IconUser /> },
  ];
  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Main">
        <Link to="/home" className="nav-item" aria-label="Home" style={{ marginBottom: 8 }}>
          <LogoMark size={34} />
          <span className="label-text display" style={{ fontSize: "1.4rem", fontWeight: 700 }}>{APP_NAME}</span>
        </Link>
        {items.map((i) => (
          <NavLink key={i.to} to={i.to} className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`} aria-label={i.label}>
            {i.icon}
            <span className="label-text">{i.label}</span>
            {i.badge ? <span className="nav-dot num">{i.badge > 9 ? "9+" : i.badge}</span> : null}
          </NavLink>
        ))}
        {isAdmin && (
          <NavLink to="/admin" className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`} aria-label="Admin">
            <IconAdmin />
            <span className="label-text">Admin</span>
          </NavLink>
        )}
        {profile?.role === "receiver" && (
          <Link to="/compose" className="btn btn-primary" style={{ marginTop: 10 }} aria-label="Share a wish">
            <IconPlus size={20} />
            <span className="label-text">Share a wish</span>
          </Link>
        )}
        <span className="spacer" />
        <button className="nav-item" style={{ background: "none", border: 0, cursor: "pointer" }} onClick={() => signOut(auth)} aria-label="Sign out">
          <IconLogout />
          <span className="label-text">Sign out</span>
        </button>
      </nav>

      <main className="main-col">
        <Outlet />
      </main>

      <aside className="aside" aria-label="Highlights">
        <AsidePanel />
      </aside>

      {profile?.role === "receiver" && (
        <Link to="/compose" className="fab" aria-label="Share a wish">
          <IconPlus size={26} />
        </Link>
      )}
      <nav className="bottom-nav" aria-label="Main">
        {items.map((i) => (
          <NavLink key={i.to} to={i.to} className={({ isActive }) => (isActive ? "active" : "")} aria-label={i.label}>
            <span className="bn-icon" aria-hidden="true">{i.icon}</span>
            <span className="bn-label" aria-hidden="true">{i.short ?? i.label}</span>
            {i.badge ? <span className="nav-dot num">{i.badge > 9 ? "9+" : i.badge}</span> : null}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

interface LbRow {
  position: number;
  name: string;
  avatarUrl: string | null;
  rank: string;
  cents: number;
}

function AsidePanel() {
  const [rows, setRows] = useState<LbRow[] | null>(null);
  useEffect(
    () =>
      onSnapshot(
        doc(db, "leaderboards", "week"),
        (s) => setRows(((s.get("byAmount") as LbRow[] | undefined) ?? []).slice(0, 5)),
        () => setRows([]),
      ),
    [],
  );
  return (
    <div className="stack-lg">
      <Wordmark size={28} />
      <div className="card stack">
        <Encourage />
      </div>
      <div className="card stack">
        <div className="row">
          <h3>Top givers this week</h3>
          <span className="spacer" />
          <Link to="/top" className="small">See all</Link>
        </div>
        {rows === null && (
          <div className="aside-skel" role="status" aria-label="Loading top givers">
            {[0, 1, 2].map((k) => (
              <div key={k} className="row"><Sk w={32} h={32} className="sk-circle" /><Sk w="55%" h={12} /></div>
            ))}
          </div>
        )}
        {rows?.length === 0 && <p className="small muted">The week is young. Every gift counts.</p>}
        {rows?.map((r) => (
          <div key={r.position} className="row">
            <span className="num muted" style={{ width: 18 }}>{r.position}</span>
            <Avatar name={r.name} url={r.avatarUrl} size={32} />
            <div style={{ minWidth: 0 }}>
              <div className="small" style={{ fontWeight: 800 }}>{r.name ?? LEADERBOARD.ANONYMOUS_NAME}</div>
              <RankChip rankId={r.rank} />
            </div>
            <span className="spacer" />
            <span className="num small">${usdFromCents(r.cents)}</span>
          </div>
        ))}
      </div>
      <p className="small muted">Receivers are never ranked. Every wish is shared with dignity.</p>
    </div>
  );
}
