/** Dev-only: the signed-in home feed with sample data, for visual QA (mounted at /__dashboard in `npm run dev`). */
import { Timestamp } from "firebase/firestore";
import { Encourage } from "../components/Bits";
import { CgAttribution, CurrencyButton } from "../components/LocalValue";
import { TopBar } from "../components/Layout";
import { LogoMark } from "../components/Logo";
import { PostCard } from "../components/PostCard";
import type { Post } from "../lib/types";
import type { User } from "firebase/auth";
import type { ReactNode } from "react";
import { GiveSheet } from "../components/GiveSheet";
import { DevAuthProvider, type Profile } from "../lib/auth";
import Compose from "./Compose";
import { GiveSuccess } from "../components/GiveSuccess";
import { MINTS, TOKEN_PROGRAM } from "../shared/onchain";
import { buildReceipt } from "../shared/receipt";
import type { DevTokenFixture } from "../components/TokenGift";

const base: Omit<Post, "id" | "authorId" | "authorName" | "text" | "neededCents" | "raisedCents"> = {
  authorAvatar: null, imageUrls: [], pendingCents: 0, giverCount: 0, thankYouNote: null,
  status: "open", hidden: false, flagged: false, lastGiver: null,
};

export const posts: Post[] = [
  { ...base, id: "d1", authorId: "u1", authorName: "Tobi Adeyemi", neededCents: 8500, raisedCents: 5200, pendingCents: 1000, giverCount: 4,
    text: "My shop freezer broke and I sell cold drinks for a living. A repair technician quoted $85 (quote attached). Fixing it gets my income back this week.",
    lastGiver: { name: null, rank: "kindred" }, createdAt: Timestamp.fromMillis(Date.now() - 3 * 3600_000) },
  // Naira-first sample: asked as ₦120,000 at $1 = ₦1,356.20 (CoinGecko fixture of 2026-12-03).
  { ...base, id: "d2", authorId: "u2", authorName: "Amaka Nwosu", neededCents: 8848, raisedCents: 6371, giverCount: 9,
    goalCurrency: "ngn", goalAmount: 120000, goalFxPerUsd: 1356.2, raisedGoal: 86400,
    text: "Final-year nursing exam fee due on Friday: ₦120,000. I have the receipt and my school ID attached. Any help means I sit the exam.",
    lastGiver: { name: "Kemi O.", rank: "guardian" }, createdAt: Timestamp.fromMillis(Date.now() - 7 * 3600_000) },
  { ...base, id: "d3", authorId: "u3", authorName: "Ngozi Eze", neededCents: 4000, raisedCents: 4000, giverCount: 6, status: "funded",
    text: "Glasses for my daughter so she can read the board at school. Optician's prescription and quote attached.",
    lastGiver: { name: null, rank: "spark" }, createdAt: Timestamp.fromMillis(Date.now() - 26 * 3600_000) },
];

export default function DevDashboard() {
  return (
    <>
      <TopBar title={<span className="row" style={{ gap: 8 }}><span className="mobile-only"><LogoMark size={26} /></span> Home</span>}>
        <div className="topbar-sub" style={{ background: "var(--topbar-bg)", borderBottom: "1px solid var(--border)", paddingTop: 10 }}>
          <Encourage />
          <div className="segmented" role="tablist" style={{ marginTop: 10 }}>
            <button role="tab" aria-selected>Open wishes</button>
            <button role="tab" aria-selected={false}>All</button>
          </div>
          <div className="row" style={{ justifyContent: "space-between", marginTop: 8, gap: 8 }}>
            <CgAttribution />
            <CurrencyButton />
          </div>
        </div>
      </TopBar>
      {posts.map((p) => <PostCard key={p.id} post={p} canGive onGive={() => undefined} onReport={() => undefined} />)}
    </>
  );
}

/** Sample signed-in giver. Address is from the public Solana cookbook test phrase (devnet, no funds). */
const devProfile: Profile = {
  uid: "dev-giver", fullName: "Bola Adebayo", role: "giver", address: "5vftMkHL72JaJG6ExQfGAsT2uGVHpRR7oTNUPMs68Y2N",
  avatarUrl: null, bio: "", publicGiving: true, badges: ["first-gift"], rank: "spark", suspended: false,
};
export function DevAuth({ children }: { children: ReactNode }) {
  const user = { uid: devProfile.uid, email: "dev@example.com", emailVerified: true } as unknown as User;
  return <DevAuthProvider value={{ user, profile: devProfile, isAdmin: false, loading: false, refreshClaims: async () => {} }}>{children}</DevAuthProvider>;
}

export function DevGive() {
  return (
    <>
      <DevDashboard />
      <GiveSheet post={posts[1]} receiverOverride="GcXbfQ5yY3uxCyBNDPBbR5FjumHf89E7YHXuULfGDBBv" onClose={() => undefined} onSuccess={() => undefined} />
    </>
  );
}

/** Dev-only: the "Share a wish" screen as a sample receiver (/__compose). */
export function DevCompose() {
  const user = { uid: "dev-receiver", email: "r@example.com", emailVerified: true } as unknown as User;
  const p: Profile = { ...devProfile, uid: "dev-receiver", fullName: "Amaka Nwosu", role: "receiver", rank: "seed", badges: [] };
  return <DevAuthProvider value={{ user, profile: p, isAdmin: false, loading: false, refreshClaims: async () => {} }}><Compose /></DevAuthProvider>;
}

/** Sample wallet tokens (dev/screenshots only). On-chain data for them is mocked in scripts/shots-longtail-v2.mjs. */
export const SCAM_MINT = "ScAmPLe1111111111111111111111111111111111111";
export const FROZEN_MINT = "FRoZEn11111111111111111111111111111111111111";
export const devTokens: DevTokenFixture = {
  tokens: [
    { mint: MINTS.USDC, units: 42_500_000n, decimals: 6, program: TOKEN_PROGRAM },
    { mint: MINTS.BONK, units: 250_000_000_000n, decimals: 5, program: TOKEN_PROGRAM },
    { mint: MINTS.JUP, units: 18_250_000n, decimals: 6, program: TOKEN_PROGRAM },
    { mint: SCAM_MINT, units: 9_000_000_000_000n, decimals: 6, program: TOKEN_PROGRAM },
    { mint: FROZEN_MINT, units: 1_000_000_000n, decimals: 6, program: TOKEN_PROGRAM },
  ],
  mints: {
    [MINTS.USDC]: { program: TOKEN_PROGRAM, decimals: 6, mintAuthority: "BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG", freezeAuthority: "7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar" },
    [MINTS.BONK]: { program: TOKEN_PROGRAM, decimals: 5, mintAuthority: null, freezeAuthority: null },
    [MINTS.JUP]: { program: TOKEN_PROGRAM, decimals: 6, mintAuthority: null, freezeAuthority: null },
    [SCAM_MINT]: { program: TOKEN_PROGRAM, decimals: 6, mintAuthority: "ScAmPLe1111111111111111111111111111111111111", freezeAuthority: null },
    [FROZEN_MINT]: { program: TOKEN_PROGRAM, decimals: 6, mintAuthority: null, freezeAuthority: "FRoZEn11111111111111111111111111111111111111" },
  },
};

/** Dev-only: the give sheet with the "Pay with" token picker open (/__tokens). */
export function DevTokens() {
  return (
    <>
      <DevDashboard />
      <GiveSheet post={posts[1]} receiverOverride="GcXbfQ5yY3uxCyBNDPBbR5FjumHf89E7YHXuULfGDBBv" devTokens={devTokens} devStart={{ picker: true }} onClose={() => undefined} onSuccess={() => undefined} />
    </>
  );
}

/** Dev-only: the give sheet paying ₦5,000 in USDC (/__give-usdc). */
export function DevGiveUsdc() {
  const usdc = { mint: MINTS.USDC, symbol: "USDC", decimals: 6, balance: 42_500_000n, priceUsd: 0.9998, safety: { ok: true, blocks: [], notes: ["USDC (Circle) can be frozen by its issuer, as regulated stablecoins can. Grantly allows it."], liquidityUsd: 2.1e8 } };
  return (
    <>
      <DevDashboard />
      <GiveSheet post={posts[1]} receiverOverride="GcXbfQ5yY3uxCyBNDPBbR5FjumHf89E7YHXuULfGDBBv" devTokens={devTokens} devStart={{ token: usdc, amount: "5000", receiverHasAccount: false }} onClose={() => undefined} onSuccess={() => undefined} />
    </>
  );
}

/** Dev-only: the after-gift screen with a verified receipt (/__receipt). Block time 2026-12-07 10:14 WAT. */
export function DevReceipt() {
  const receipt = buildReceipt({
    asset: { kind: "spl", mint: MINTS.USDC, symbol: "USDC", decimals: 6, units: "3687400" },
    unitUsd: 0.9998,
    pricedAt: 1796634840,
    ngnPerUsd: 1356.2,
    sources: { unit: "coingecko-range", fx: "coingecko-range" },
  });
  return (
    <GiveSuccess
      post={posts[1]}
      onDone={() => undefined}
      result={{ status: "recorded", signature: "x", explorerUrl: "#", amountUsd: (receipt.usdCents / 100).toFixed(2), sol: null, rankUp: null, newBadges: [], postFunded: false, asset: { kind: "spl", mint: MINTS.USDC, symbol: "USDC", amount: "3.6874" }, receipt }}
    />
  );
}
