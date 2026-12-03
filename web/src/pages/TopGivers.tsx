import { doc, onSnapshot } from "firebase/firestore";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { LEADERBOARD, type LeaderboardPeriod } from "../shared/appConfig";
import { Avatar, EmptyState, RankChip, VerifiedFor } from "../components/Bits";
import { IconCrown, IconTrophy } from "../components/Icons";
import { TopBar } from "../components/Layout";
import { ListSkeleton } from "../components/Skeleton";
import { db } from "../firebase";
import { useAuth } from "../lib/auth";
import { timeAgo, tsMillis, usdFromCents } from "../lib/format";
import type { GiverStatsDoc } from "../lib/types";

interface Row {
  position: number;
  anonymous: boolean;
  name: string;
  uid: string | null;
  avatarUrl: string | null;
  rank: string;
  cents: number;
  wishes: number;
}
interface Board {
  periodId: string;
  byAmount: Row[];
  byWishes: Row[];
  updatedAt?: { toMillis: () => number };
}

const LABELS: Record<LeaderboardPeriod, string> = { week: "This week", month: "This month", alltime: "All time" };

export default function TopGivers() {
  const { user, profile } = useAuth();
  const [period, setPeriod] = useState<LeaderboardPeriod>("week");
  const [sort, setSort] = useState<"byAmount" | "byWishes">("byAmount");
  const [board, setBoard] = useState<Board | null | undefined>(undefined);
  const [mine, setMine] = useState<GiverStatsDoc | null>(null);

  useEffect(() => {
    setBoard(undefined);
    return onSnapshot(doc(db, "leaderboards", period), (s) => setBoard(s.exists() ? (s.data() as Board) : null), () => setBoard(null));
  }, [period]);
  useEffect(() => {
    if (!user || profile?.role !== "giver") return;
    return onSnapshot(doc(db, "giverStats", user.uid), (s) => setMine((s.data() as GiverStatsDoc) ?? null), () => setMine(null));
  }, [user, profile?.role]);

  const rows = board?.[sort] ?? [];
  const myPos = mine?.positions?.[period];
  const myPlace = myPos && board && myPos.periodId === board.periodId ? myPos[sort] : undefined;

  return (
    <>
      <TopBar title="Top givers">
        <div>
          <div className="tabs" role="tablist">
            {LEADERBOARD.PERIODS.map((p) => (
              <button key={p} role="tab" className="tab" aria-selected={period === p} onClick={() => setPeriod(p)}>{LABELS[p]}</button>
            ))}
          </div>
          <div className="page-pad" style={{ paddingTop: 10, paddingBottom: 10 }}>
            <div className="segmented" role="tablist" aria-label="Rank by">
              <button role="tab" aria-selected={sort === "byAmount"} onClick={() => setSort("byAmount")}>Amount given</button>
              <button role="tab" aria-selected={sort === "byWishes"} onClick={() => setSort("byWishes")}>Wishes granted</button>
            </div>
          </div>
        </div>
      </TopBar>

      {myPlace && <div className="lb-me">You're #{myPlace} {LABELS[period].toLowerCase()} {profile?.publicGiving ? "" : "(shown as Anonymous Giver)"}</div>}

      {board === undefined && <ListSkeleton rows={8} />}
      {board !== undefined && rows.length === 0 && (
        <EmptyState icon={<IconTrophy />} title="No gifts here yet">
          When givers grant wishes, the most generous hearts appear here. Every gift counts, big or small.
        </EmptyState>
      )}
      {rows.map((r) => {
        const crown = r.position <= 3;
        const name = (
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.anonymous ? LEADERBOARD.ANONYMOUS_NAME : r.name}{!r.anonymous && <VerifiedFor uid={r.uid} size={15} />}</div>
            <RankChip rankId={r.rank} />
          </div>
        );
        return (
          <div key={`${sort}-${r.position}`} className={`lb-row ${crown ? "top" : ""} ${r.position === 1 ? "first" : ""}`}>
            {crown ? <IconCrown className="crown" aria-label={`Rank ${r.position}`} /> : <span className="lb-pos num">{r.position}</span>}
            <Avatar name={r.anonymous ? "?" : r.name} url={r.avatarUrl} size={40} />
            {r.uid ? <Link to={`/u/${r.uid}`} style={{ color: "inherit", minWidth: 0 }}>{name}</Link> : name}
            <div style={{ textAlign: "right" }}>
              <div className="num" style={{ fontWeight: 800 }}>{sort === "byAmount" ? `$${usdFromCents(r.cents)}` : r.wishes}</div>
              <div className="small muted">{sort === "byAmount" ? "USD given" : r.wishes === 1 ? "wish" : "wishes"}</div>
            </div>
          </div>
        );
      })}
      <p className="page-pad small muted">
        Computed on our servers from confirmed gifts{board?.updatedAt ? `, updated ${timeAgo(tsMillis(board.updatedAt))} ago` : ""}. Givers are anonymous unless they choose otherwise in their profile. Receivers are never ranked.
      </p>
    </>
  );
}
