import { collection, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { EmptyState, Encourage } from "../components/Bits";
import { CgAttribution, CurrencyButton, PriceStatus } from "../components/LocalValue";
import { IconGift, IconSparkle } from "../components/Icons";
import { TopBar } from "../components/Layout";
import { LogoMark } from "../components/Logo";
import { FeedSkeleton } from "../components/Skeleton";
import { useGiveFlow } from "../components/useGiveFlow";
import { PostCard } from "../components/PostCard";
import { db } from "../firebase";
import { useAuth } from "../lib/auth";
import type { Post } from "../lib/types";

const PAGE = 15;

export default function Feed() {
  const { user, profile } = useAuth();
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [pages, setPages] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useState<"open" | "all">("open");
  const { openGive, openReport, ui } = useGiveFlow();

  useEffect(() => {
    const q = query(collection(db, "posts"), where("hidden", "==", false), orderBy("createdAt", "desc"), limit(PAGE * pages));
    return onSnapshot(
      q,
      (s) => {
        setPosts(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Post));
        setError(null);
      },
      () => setError("We couldn't load wishes. Check your connection."),
    );
  }, [pages, attempt]);

  const visible = posts?.filter((p) => filter === "all" || p.status === "open") ?? null;
  const isGiver = profile?.role === "giver";

  return (
    <>
      <TopBar
        title={<span className="row" style={{ gap: 8 }}><span className="mobile-only"><LogoMark size={26} /></span> Home</span>}
      >
        <div className="topbar-sub" style={{ background: "var(--topbar-bg)", borderBottom: "1px solid var(--border)", paddingTop: 10 }}>
          {isGiver ? <Encourage /> : <div className="encourage"><span aria-hidden="true">✦</span> Your story matters. Share it with dignity.</div>}
          <div className="segmented" role="tablist" style={{ marginTop: 10 }}>
            <button role="tab" aria-selected={filter === "open"} onClick={() => setFilter("open")}>Open wishes</button>
            <button role="tab" aria-selected={filter === "all"} onClick={() => setFilter("all")}>All</button>
          </div>
          <div className="row" style={{ justifyContent: "space-between", marginTop: 8, gap: 8 }}>
            <CgAttribution />
            <CurrencyButton />
          </div>
        </div>
      </TopBar>

      <PriceStatus className="feed-price-status" />
      {error && (
        <div className="alert alert-danger price-status" style={{ margin: 16 }} role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-sm" onClick={() => { setError(null); setAttempt((a) => a + 1); }}>Retry</button>
        </div>
      )}
      {visible === null && !error && <FeedSkeleton />}
      {visible?.length === 0 && (
        <EmptyState
          icon={<IconSparkle />}
          title={filter === "open" ? "Every wish is granted, for now" : "No wishes yet"}
          action={profile?.role === "receiver" ? <Link to="/compose" className="btn btn-primary">Share a wish</Link> : undefined}
        >
          {filter === "open"
            ? "New wishes appear here the moment they're shared. Thank you for being ready to help."
            : "When people share their wishes, they'll show up here."}
        </EmptyState>
      )}
      {visible?.map((p) => (
        <PostCard key={p.id} post={p} canGive={isGiver && p.authorId !== user?.uid} onGive={openGive} onReport={p.authorId !== user?.uid ? openReport : undefined} />
      ))}
      {posts && posts.length >= PAGE * pages && (
        <div className="page-pad center">
          <button className="btn" onClick={() => setPages((n) => n + 1)}><IconGift size={18} /> Load more wishes</button>
        </div>
      )}
      {ui}
    </>
  );
}
