/** Skeleton placeholders with a moving shimmer stripe. */
import type { CSSProperties } from "react";

export function Sk({ w = "100%", h = 12, r, className = "", style }: { w?: number | string; h?: number | string; r?: number | string; className?: string; style?: CSSProperties }) {
  return <div className={`sk ${className}`} style={{ width: w, height: h, borderRadius: r, ...style }} aria-hidden="true" />;
}

export function PostSkeleton({ withImage = false }: { withImage?: boolean }) {
  return (
    <div className="post" aria-hidden="true">
      <Sk w={44} h={44} className="sk-circle" />
      <div className="stack" style={{ gap: 9 }}>
        <div className="row">
          <Sk w={120} h={13} />
          <Sk w={50} h={13} />
        </div>
        <Sk h={12} />
        <Sk w="88%" h={12} />
        <Sk w="64%" h={12} />
        {withImage && <Sk h={180} r={18} />}
        <Sk h={10} r={10} style={{ marginTop: 4 }} />
        <div className="row">
          <Sk w={90} h={34} r={999} />
          <Sk w={70} h={12} />
        </div>
      </div>
    </div>
  );
}

export function FeedSkeleton() {
  return (
    <div role="status" aria-label="Loading wishes">
      <PostSkeleton withImage />
      <PostSkeleton />
      <PostSkeleton withImage />
    </div>
  );
}

export function WalletSkeleton() {
  return (
    <div className="page-pad stack-lg" role="status" aria-label="Loading wallet">
      <Sk h={150} r={22} />
      <div className="row">
        <Sk h={44} r={999} />
        <Sk h={44} r={999} />
      </div>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="row">
          <Sk w={38} h={38} className="sk-circle" />
          <div className="stack" style={{ flex: 1, gap: 6 }}>
            <Sk w="50%" h={12} />
            <Sk w="30%" h={10} />
          </div>
          <Sk w={60} h={14} />
        </div>
      ))}
    </div>
  );
}

export function ProfileSkeleton() {
  return (
    <div role="status" aria-label="Loading profile">
      <Sk h={120} r={0} />
      <div className="profile-head stack">
        <Sk w={84} h={84} className="sk-circle" style={{ border: "4px solid var(--bg)" }} />
        <Sk w={180} h={20} />
        <Sk w={120} h={12} />
        <div className="stat-grid">
          <Sk h={70} r={18} />
          <Sk h={70} r={18} />
          <Sk h={70} r={18} />
        </div>
      </div>
    </div>
  );
}

export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="row" style={{ padding: "12px 16px", borderBottom: "1px solid var(--border)" }}>
          <Sk w={40} h={40} className="sk-circle" />
          <div className="stack" style={{ flex: 1, gap: 6 }}>
            <Sk w="60%" h={12} />
            <Sk w="35%" h={10} />
          </div>
        </div>
      ))}
    </div>
  );
}
