import { Link } from "react-router-dom";
import { LEADERBOARD } from "../shared/appConfig";
import type { Post } from "../lib/types";
import { timeAgo, tsMillis, usdFromCents } from "../lib/format";
import { Avatar, ProgressBar, RankChip, VerifiedFor } from "./Bits";
import { IconCheck, IconFlag, IconGift } from "./Icons";
import { LocalProgress, WishProgressLines } from "./LocalValue";
import { goalOf } from "../shared/wishGoal";

export function PostCard({
  post,
  canGive,
  onGive,
  onReport,
  linkToPost = true,
}: {
  post: Post;
  canGive: boolean;
  onGive?: (p: Post) => void;
  onReport?: (p: Post) => void;
  linkToPost?: boolean;
}) {
  const raised = post.raisedCents ?? 0;
  const pending = post.pendingCents ?? 0;
  const needed = Math.max(1, post.neededCents);
  // Naira-first wishes measure progress in the currency they were asked in (old wishes: USD).
  const goal = goalOf(post);
  const pct = goal.legacy ? raised / needed : goal.amount > 0 ? goal.raised / goal.amount : 0;
  const n = post.imageUrls?.length ?? 0;
  const body = (
    <>
      <p className="post-text">{post.text}</p>
      {n > 0 && (
        <div className={`post-images n${Math.min(n, 4)}`}>
          {post.imageUrls.slice(0, 4).map((u) => (
            <img key={u} src={u} alt="Supporting photo shared by the wish owner" loading="lazy" decoding="async" />
          ))}
        </div>
      )}
    </>
  );
  return (
    <article className="post">
      <Link to={`/u/${post.authorId}`} aria-label={`${post.authorName}'s profile`}>
        <Avatar name={post.authorName} url={post.authorAvatar} />
      </Link>
      <div style={{ minWidth: 0 }}>
        <div className="post-head">
          <Link to={`/u/${post.authorId}`} className="post-name name-line">{post.authorName}<VerifiedFor uid={post.authorId} size={16} /></Link>
          <span className="post-time">· {timeAgo(tsMillis(post.createdAt))}</span>
          {post.status === "funded" && <span className="chip chip-ok"><IconCheck size={13} /> Granted</span>}
          {post.status === "closed" && <span className="chip">Closed</span>}
          {post.hidden && <span className="chip chip-warn">Hidden by moderators</span>}
        </div>
        {linkToPost ? <Link to={`/post/${post.id}`} style={{ color: "inherit", textDecoration: "none" }}>{body}</Link> : body}

        <div className="post-progress">
          <ProgressBar value={pct} pending={pending / needed} label="Amount raised" />
          <div className="post-progress-meta">
            {goal.legacy ? (
              <span><strong className="num">${usdFromCents(raised)}</strong> <span className="muted">of</span> <span className="num">${usdFromCents(needed)}</span></span>
            ) : (
              <span className="num muted">{Math.round(Math.min(1, pct) * 100)}% granted</span>
            )}
            <span className="num muted">{post.giverCount ?? 0} {post.giverCount === 1 ? "giver" : "givers"}</span>
          </div>
          {goal.legacy ? <LocalProgress raisedCents={raised} neededCents={needed} /> : <WishProgressLines wish={post} />}
        </div>

        {post.lastGiver && (
          <div className="post-givers">
            <span>Recently supported by</span>
            <strong style={{ color: "var(--text-2)" }}>{post.lastGiver.name ?? LEADERBOARD.ANONYMOUS_NAME}</strong>
            <RankChip rankId={post.lastGiver.rank} />
          </div>
        )}

        <div className="post-actions">
          {post.status === "open" && canGive && (
            <button className="btn btn-primary btn-sm" onClick={() => onGive?.(post)}>
              <IconGift size={18} /> Give
            </button>
          )}
          {linkToPost && <Link className="btn btn-ghost btn-sm" to={`/post/${post.id}`}>Details</Link>}
          <span className="spacer" />
          {onReport && (
            <button className="icon-btn" aria-label="Report this wish" title="Report" onClick={() => onReport(post)}>
              <IconFlag size={18} />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
