/** Dev-only visual gallery (mounted at /__preview when running `npm run dev`). Not shipped in production. */
import { useState } from "react";
import { Timestamp } from "firebase/firestore";
import { BadgeGrid, Encourage, RankChip, RankProgress, EmptyState } from "../components/Bits";
import { GiveSuccess } from "../components/GiveSuccess";
import { IconSparkle } from "../components/Icons";
import { PostCard } from "../components/PostCard";
import { FeedSkeleton, WalletSkeleton } from "../components/Skeleton";
import { Splash } from "../components/Splash";
import { RANKS } from "../shared/appConfig";
import type { Post } from "../lib/types";

const sample: Post = {
  id: "demo", authorId: "u1", authorName: "Tobi Adeyemi", authorAvatar: null,
  text: "My shop freezer broke and I sell cold drinks for a living. A repair technician quoted $85 (quote attached). Fixing it gets my income back this week.",
  imageUrls: [], neededCents: 8500, raisedCents: 5200, pendingCents: 1000, giverCount: 4,
  thankYouNote: "Thank you for standing with me. I won't forget this.", status: "open", hidden: false, flagged: false,
  lastGiver: { name: null, rank: "kindred" }, createdAt: Timestamp.fromMillis(Date.now() - 3 * 3600_000),
};

export default function DevPreview() {
  const [view, setView] = useState(new URLSearchParams(location.search).get("v") ?? "feed");
  if (view === "success")
    return <GiveSuccess post={sample} onDone={() => setView("feed")} result={{ status: "recorded", signature: "x", explorerUrl: "#", amountUsd: "25.00", sol: "0.1786", rankUp: "kindred", newBadges: ["first-gift"], postFunded: false }} />;
  if (view === "splash") return <Splash show />;
  if (view === "skeleton") return (<><FeedSkeleton /><WalletSkeleton /></>);
  return (
    <div style={{ maxWidth: 620, margin: "0 auto" }}>
      <div className="page-pad"><Encourage /></div>
      <PostCard post={sample} canGive onGive={() => setView("success")} onReport={() => undefined} />
      <PostCard post={{ ...sample, id: "d2", authorName: "Ngozi Eze", status: "funded", raisedCents: 8500, pendingCents: 0, lastGiver: { name: "Kemi O.", rank: "guardian" } }} canGive={false} />
      <div className="page-pad stack">
        <div className="row-wrap">{RANKS.map((r) => <RankChip key={r.id} rankId={r.id} />)}</div>
        <div className="card"><RankProgress cents={3400} /></div>
        <BadgeGrid earned={["first-gift", "wishes-5", "streak-7"]} />
      </div>
      <EmptyState icon={<IconSparkle />} title="Every wish is granted, for now">New wishes appear here the moment they're shared.</EmptyState>
    </div>
  );
}
