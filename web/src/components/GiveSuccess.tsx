/**
 * The moment after a gift: a subtle single-colour heart burst (CSS only), then a swipeable,
 * auto-advancing carousel of blessings (and the receiver's own thank-you if they wrote one).
 * Reduced-motion users get a calm static list.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { RANKS } from "../shared/appConfig";
import type { GiftResult } from "../lib/api";
import { useReducedMotion } from "../lib/motion";
import { BLESSINGS, ENCOURAGEMENTS, shuffled } from "../lib/words";
import type { Post } from "../lib/types";
import { Encourage, RankIcon } from "./Bits";
import { IconHeartFill } from "./Icons";
import { PriceSourceCredit } from "./Money";
import { usePrice } from "../lib/hooks";
import { BADGES } from "../shared/appConfig";
import { formatFiat } from "../shared/localMoney";
import { GiftReceiptCard } from "./TokenGift";

interface Card {
  text: string;
  from?: string;
}

export function GiveSuccess({ result, post, onDone }: { result: GiftResult; post: Post; onDone: () => void }) {
  const reduced = useReducedMotion();
  const first = post.authorName.split(" ")[0];
  const cards = useMemo<Card[]>(() => {
    const pool = shuffled(BLESSINGS).slice(0, 5).map((text) => ({ text }));
    return post.thankYouNote ? [{ text: post.thankYouNote, from: `From ${first}` }, ...pool] : pool;
  }, [post.thankYouNote, first]);

  const confetti = useMemo(
    () =>
      Array.from({ length: 12 }, (_, i) => {
        const angle = (i / 12) * Math.PI * 2;
        const dist = 62 + Math.random() * 18;
        return {
          ["--x" as string]: `${Math.cos(angle) * dist}px`,
          ["--y" as string]: `${Math.sin(angle) * dist}px`,
          ["--d" as string]: `${0.05 + Math.random() * 0.08}s`,
        };
      }),
    [],
  );

  const [showCards, setShowCards] = useState(reduced);
  useEffect(() => {
    if (reduced) return;
    const t = setTimeout(() => setShowCards(true), 1100);
    return () => clearTimeout(t);
  }, [reduced]);

  // The "≈ $X" above was worked out on this device from the live SOL price; credit that price's source.
  const { price } = usePrice();
  const sentText = result.asset?.kind === "spl" ? `${result.asset.amount} ${result.asset.symbol}` : `${result.sol} SOL`;
  const rank = result.rankUp ? RANKS.find((r) => r.id === result.rankUp) : null;
  const newBadges = BADGES.filter((b) => result.newBadges?.includes(b.id));

  return (
    <div className="success" role="dialog" aria-modal="true" aria-labelledby="success-title">
      <div className="success-card">
        <div className="heart-burst" aria-hidden="true">
          <div className="confetti">{confetti.map((s, i) => <i key={i} style={s} />)}</div>
          <span className="ring" />
          <IconHeartFill className="heart" />
        </div>
        <h2 id="success-title">Wish moved forward</h2>
        <div>
          {result.receipt?.ngn != null ? (
            <div className="success-amount money num">{result.status === "recorded" ? "" : "≈ "}{formatFiat(result.receipt.ngn, "ngn")} <span className="small muted">· ${result.amountUsd}</span></div>
          ) : (
            <div className="success-amount money num">≈ ${result.amountUsd} USDT</div>
          )}
          <p className="muted num">{sentText} sent to {post.authorName}{result.status === "pending" ? " ✓" : ""}</p>
          {result.status === "pending" && price && !result.receipt && <p className="small muted" style={{ margin: 0 }}>Value at the latest SOL price · <PriceSourceCredit source={price.source} /></p>}
        </div>
        {result.receipt && <GiftReceiptCard receipt={result.receipt} estimate={result.status !== "recorded"} explorerUrl={null} />}
        {result.postFunded && <p className="chip chip-ok">You completed this wish ✨</p>}

        {rank && (
          <div className="rankup" style={{ ["--rank-color" as string]: rank.color }}>
            <RankIcon icon={rank.icon} className="rank-glyph" />
            <strong className="display">You're now {rank.name}</strong>
            <span className="small muted">A new rank for a generous heart.</span>
          </div>
        )}
        {newBadges.length > 0 && (
          <div className="row-wrap" style={{ justifyContent: "center" }}>
            {newBadges.map((b) => (
              <span key={b.id} className="chip">{b.emoji} {b.name}</span>
            ))}
          </div>
        )}

        {showCards && (reduced ? <StaticBlessings cards={cards} /> : <BlessingCarousel cards={cards} />)}

        <Encourage lines={ENCOURAGEMENTS} />
        <div className="row success-actions" style={{ width: "100%" }}>
          {result.explorerUrl && (
            <a className="btn btn-ghost" href={result.explorerUrl} target="_blank" rel="noreferrer">View on explorer</a>
          )}
          <span className="spacer" />
          <button className="btn btn-gold" onClick={onDone} autoFocus>Done</button>
        </div>
      </div>
    </div>
  );
}

function StaticBlessings({ cards }: { cards: Card[] }) {
  return (
    <ul className="blessing-list" aria-label="Blessings for you">
      {cards.map((c, i) => (
        <li key={i}>
          {c.text}
          {c.from && <div className="small muted">{c.from}</div>}
        </li>
      ))}
    </ul>
  );
}

function BlessingCarousel({ cards }: { cards: Card[] }) {
  const [index, setIndex] = useState(0);
  const [drag, setDrag] = useState(0);
  const [paused, setPaused] = useState(false);
  const start = useRef<{ x: number; id: number } | null>(null);
  const width = useRef(1);

  useEffect(() => {
    if (paused) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % cards.length), 2500);
    return () => clearInterval(t);
  }, [paused, cards.length]);

  function down(e: PointerEvent<HTMLDivElement>) {
    start.current = { x: e.clientX, id: e.pointerId };
    width.current = e.currentTarget.clientWidth || 1;
    e.currentTarget.setPointerCapture(e.pointerId);
    setPaused(true);
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (start.current) setDrag(e.clientX - start.current.x);
  }
  function up() {
    if (!start.current) return;
    const threshold = width.current * 0.18;
    if (drag < -threshold) setIndex((i) => Math.min(cards.length - 1, i + 1));
    else if (drag > threshold) setIndex((i) => Math.max(0, i - 1));
    start.current = null;
    setDrag(0);
    setTimeout(() => setPaused(false), 2500);
  }

  return (
    <div className="stack" style={{ width: "100%", gap: 10 }}>
      <div
        className="blessings"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        aria-roledescription="carousel"
        aria-label="Blessings for you"
      >
        <div
          className={`blessing-track ${start.current ? "dragging" : ""}`}
          style={{ transform: `translate3d(calc(${-index * 100}% + ${drag}px), 0, 0)` }}
        >
          {cards.map((c, i) => (
            <div key={i} className={`blessing-card ${i === index ? "active" : ""}`} aria-hidden={i !== index} role="group" aria-roledescription="slide">
              <span>{c.text}</span>
              {c.from && <span className="from">{c.from}</span>}
            </div>
          ))}
        </div>
      </div>
      <div className="dots" role="tablist">
        {cards.map((_, i) => (
          <button key={i} aria-label={`Blessing ${i + 1}`} aria-current={i === index} onClick={() => setIndex(i)} />
        ))}
      </div>
    </div>
  );
}
