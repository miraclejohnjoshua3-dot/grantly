import { addDoc, collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, updateDoc } from "firebase/firestore";
import { useEffect, useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import { LEADERBOARD } from "../shared/appConfig";
import { Avatar, EmptyState, RankChip } from "../components/Bits";
import { IconHeart, IconSparkle } from "../components/Icons";
import { TopBar } from "../components/Layout";
import { PostCard } from "../components/PostCard";
import { CgAttribution, CurrencyButton, PriceStatus } from "../components/LocalValue";
import { PostSkeleton, ListSkeleton } from "../components/Skeleton";
import { useGiveFlow } from "../components/useGiveFlow";
import { db } from "../firebase";
import { useAuth } from "../lib/auth";
import { timeAgo, tsMillis, usdFromCents } from "../lib/format";
import type { Give, Post, WishUpdate } from "../lib/types";
import { formatFiat } from "../shared/localMoney";

export default function PostPage() {
  const { id = "" } = useParams();
  const { user, profile } = useAuth();
  const [post, setPost] = useState<Post | null | undefined>(undefined);
  const [gives, setGives] = useState<Give[] | null>(null);
  const [updates, setUpdates] = useState<WishUpdate[] | null>(null);
  const { openGive, openReport, ui } = useGiveFlow();

  useEffect(
    () => onSnapshot(doc(db, "posts", id), (s) => setPost(s.exists() ? ({ id: s.id, ...s.data() } as Post) : null), () => setPost(null)),
    [id],
  );
  useEffect(
    () =>
      onSnapshot(query(collection(db, "posts", id, "gives"), orderBy("createdAt", "desc"), limit(50)), (s) =>
        setGives(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Give)),
      () => setGives([])),
    [id],
  );
  useEffect(
    () =>
      onSnapshot(query(collection(db, "posts", id, "updates"), orderBy("createdAt", "desc"), limit(20)), (s) =>
        setUpdates(s.docs.map((d) => ({ id: d.id, ...d.data() }) as WishUpdate)),
      () => setUpdates([])),
    [id],
  );

  const isAuthor = post?.authorId === user?.uid;

  return (
    <>
      <TopBar title="Wish" back />
      {post === undefined && <PostSkeleton withImage />}
      {post === null && (
        <EmptyState icon={<IconSparkle />} title="This wish isn't available">
          It may have been removed or is under review.
        </EmptyState>
      )}
      {post && (
        <>
          <PostCard
            post={post}
            linkToPost={false}
            canGive={profile?.role === "giver" && !isAuthor}
            onGive={openGive}
            onReport={!isAuthor ? openReport : undefined}
          />
          <div className="page-pad row" style={{ justifyContent: "space-between", gap: 8, paddingTop: 0, paddingBottom: 0 }}>
            <CgAttribution />
            <CurrencyButton />
          </div>
          <PriceStatus className="feed-price-status" />
          {isAuthor && <AuthorTools post={post} />}

          <section>
            <h2 className="page-pad" style={{ paddingBottom: 0 }}>Updates</h2>
            {updates === null && <ListSkeleton rows={1} />}
            {updates?.length === 0 && <p className="page-pad muted small">{isAuthor ? "Share a thank-you or update once you're ready. Your givers will see it here." : "No updates yet."}</p>}
            {updates?.map((u) => (
              <div key={u.id} className="post" style={{ gridTemplateColumns: "40px 1fr" }}>
                <Avatar name={post.authorName} url={post.authorAvatar} size={40} />
                <div>
                  <div className="post-head">
                    <span className="post-name">{post.authorName}</span>
                    <span className="chip">{u.kind === "thanks" ? "Thank-you" : "Update"}</span>
                    <span className="post-time">· {timeAgo(tsMillis(u.createdAt))}</span>
                  </div>
                  <p className="post-text">{u.text}</p>
                </div>
              </div>
            ))}
          </section>

          <section>
            <h2 className="page-pad" style={{ paddingBottom: 0 }}>Givers</h2>
            {gives === null && <ListSkeleton rows={3} />}
            {gives?.length === 0 && (
              <EmptyState icon={<IconHeart />} title="Be the first to help">
                The first gift often gives others the confidence to join in.
              </EmptyState>
            )}
            {gives?.map((g) => (
              <div key={g.id} className="lb-row" style={{ gridTemplateColumns: "40px 1fr auto" }}>
                <Avatar name={g.giverName ?? "A G"} url={g.giverAvatar} size={40} />
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    <strong>{g.giverName ?? LEADERBOARD.ANONYMOUS_NAME}</strong>
                    <RankChip rankId={g.giverRank} />
                  </div>
                  <div className="small muted">{timeAgo(tsMillis(g.createdAt))}{g.explorerUrl && <> · <a href={g.explorerUrl} target="_blank" rel="noreferrer">receipt</a></>}</div>
                </div>
                <div className="stack" style={{ gap: 0, textAlign: "right" }}>
                  <strong className="num">{typeof g.ngn === "number" ? formatFiat(g.ngn, "ngn") : `$${usdFromCents(g.cents)}`}</strong>
                  <span className="small muted num">{typeof g.ngn === "number" ? `$${usdFromCents(g.cents)} · ` : ""}{g.assetKind === "spl" ? g.symbol ?? "token" : "SOL"}</span>
                </div>
              </div>
            ))}
          </section>
        </>
      )}
      {ui}
    </>
  );
}

function AuthorTools({ post }: { post: Post }) {
  const { user } = useAuth();
  const [kind, setKind] = useState<"thanks" | "update">(post.status === "funded" ? "thanks" : "update");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function share(e: FormEvent) {
    e.preventDefault();
    if (!user || text.trim().length < 2) return;
    setBusy(true);
    try {
      await addDoc(collection(db, "posts", post.id, "updates"), { authorId: user.uid, kind, text: text.trim(), createdAt: serverTimestamp() });
      setText("");
      setMsg("Shared on your wish. Your givers will see it here.");
    } catch {
      setMsg("Could not share right now. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function closeWish() {
    if (!confirm("Close this wish? It will stop accepting gifts. This can't be undone.")) return;
    await updateDoc(doc(db, "posts", post.id), { status: "closed", updatedAt: serverTimestamp() });
  }

  return (
    <form className="page-pad stack card" style={{ margin: 16 }} onSubmit={share}>
      <h3>{post.status === "funded" ? "Your wish is granted. Say thank you?" : "Keep your givers in the loop"}</h3>
      <div className="segmented" role="tablist">
        <button type="button" role="tab" aria-selected={kind === "thanks"} onClick={() => setKind("thanks")}>Thank-you</button>
        <button type="button" role="tab" aria-selected={kind === "update"} onClick={() => setKind("update")}>Update</button>
      </div>
      <textarea className="input" maxLength={1000} placeholder={kind === "thanks" ? "Tell your givers what their help made possible." : "Share progress, a receipt, or what happens next."} value={text} onChange={(e) => setText(e.target.value)} />
      {msg && <p className="small ok-text">{msg}</p>}
      <div className="row">
        {post.status === "open" && <button type="button" className="btn btn-ghost btn-sm" onClick={closeWish}>Close wish</button>}
        <span className="spacer" />
        <button className="btn btn-primary btn-sm" disabled={busy || text.trim().length < 2}>{busy ? "Sharing…" : "Share"}</button>
      </div>
    </form>
  );
}
