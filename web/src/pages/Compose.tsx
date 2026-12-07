import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { useEffect, useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Avatar } from "../components/Bits";
import { IconImage, IconX } from "../components/Icons";
import { TopBar } from "../components/Layout";
import { db } from "../firebase";
import { useAuth } from "../lib/auth";
import { amountValid, usdFromCents } from "../lib/format";
import { imageToDataUrl, POST_IMAGE } from "../lib/image";
import { CgAttribution } from "../components/LocalValue";
import { useLocalValue } from "../lib/localValue";
import { fiatInfo, fiatPerUsd, formatFiat, parseFiatInput } from "../shared/localMoney";
import { draftGoal } from "../shared/wishGoal";

const MAX_IMAGES = 3;

export default function Compose() {
  const { user, profile } = useAuth();
  const nav = useNavigate();
  const [text, setText] = useState("");
  const [amount, setAmount] = useState("");
  // Naira-first (2026-12-07): the ask is saved in the receiver's own currency (never re-priced), plus its USD value
  // and the CoinGecko rate at posting. Progress is measured in that currency.
  const { fiat, snap, toUsdCents } = useLocalValue();
  const localReady = fiat !== "usd" && fiatPerUsd(snap, fiat) !== null;
  const [inLocal, setInLocal] = useState(true);
  const local = localReady && inLocal;
  const typed = amount === "" ? null : local ? parseFiatInput(amount, fiat) : amountValid(amount) ? Number(amount) : null;
  const neededCentsPreview = typed === null ? null : local ? toUsdCents(typed) : Math.round(typed * 100);
  const draft = draftGoal(typed, local ? fiat : "usd", snap ?? { rates: { usd: 1 } });
  const [thanks, setThanks] = useState("");
  const [files, setFiles] = useState<{ file: File; url: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => files.forEach((f) => URL.revokeObjectURL(f.url)), [files]);

  if (profile && profile.role !== "receiver") return <Navigate to="/home" replace />;

  function addFiles(list: FileList | null) {
    if (!list) return;
    const next = [...files];
    for (const f of Array.from(list)) {
      if (next.length >= MAX_IMAGES) break;
      if (!/^image\/(jpeg|png|webp)$/.test(f.type)) {
        setError("Only JPG, PNG or WebP photos are supported.");
        continue;
      }
      next.push({ file: f, url: URL.createObjectURL(f) });
    }
    setFiles(next);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!user || !profile) return;
    setError(null);
    if (text.trim().length < 10) return setError("Tell givers a little more (at least 10 characters).");
    if (neededCentsPreview === null || neededCentsPreview < 100)
      return setError(local ? `Enter an amount in ${fiat.toUpperCase()}.` : "Enter an amount (min $1).");
    if (neededCentsPreview > 1_000_000) return setError("Wishes can be up to $10,000.");
    setBusy(true);
    try {
      const imageUrls: string[] = [];
      for (let i = 0; i < files.length; i++) {
        setStatus(`Preparing photo ${i + 1} of ${files.length}…`);
        imageUrls.push(await imageToDataUrl(files[i].file, POST_IMAGE.maxSide, POST_IMAGE.quality, POST_IMAGE.maxChars));
      }
      setStatus("Publishing…");
      const neededCents = neededCentsPreview;
      const goal = draft.ok ? { goalCurrency: draft.goalCurrency, goalAmount: draft.goalAmount, goalFxPerUsd: draft.goalFxPerUsd, raisedGoal: 0 } : {};
      const base = {
        authorId: user.uid,
        authorName: profile.fullName,
        authorAvatar: profile.avatarUrl ?? null,
        text: text.trim(),
        imageUrls,
        neededCents,
        raisedCents: 0,
        giverCount: 0,
        thankYouNote: thanks.trim() || null,
        status: "open",
        hidden: false,
        flagged: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      let docRef;
      try {
        docRef = await addDoc(collection(db, "posts"), { ...goal, ...base });
      } catch (err) {
        // Until the naira-first Firestore rules are deployed, the server refuses the extra fields: post the
        // wish the old way (USD at today's rate) rather than losing it.
        if (!("goalCurrency" in goal) || (err as { code?: string }).code !== "permission-denied") throw err;
        docRef = await addDoc(collection(db, "posts"), base);
      }
      nav(`/post/${docRef.id}`);
    } catch (err) {
      setError(err instanceof Error && err.message.length < 120 ? err.message : "Could not publish your wish. Please try again.");
    } finally {
      setBusy(false);
      setStatus(null);
    }
  }

  return (
    <>
      <TopBar title="Share a wish" back />
      <form className="page-pad stack-lg" onSubmit={submit}>
        {profile?.suspended && <p className="alert alert-warn">Your account is under review, so you can't post right now.</p>}
        <div className="row" style={{ alignItems: "flex-start" }}>
          <Avatar name={profile?.fullName} url={profile?.avatarUrl} />
          <label className="field" style={{ flex: 1 }}>
            <span className="sr-only">Your wish</span>
            <textarea
              className="input"
              placeholder="What do you need, and what will it make possible? Be specific: what it's for, by when, and what you've already arranged."
              maxLength={2000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              style={{ minHeight: 160 }}
            />
            <span className="help num" style={{ textAlign: "right" }}>{text.length}/2000</span>
          </label>
        </div>

        <div className="field">
          <div className="amount-mode">
            <label className="label" htmlFor="need-amount">Amount needed ({local ? fiat.toUpperCase() : "USD"})</label>
            {localReady && (
              <div className="segmented" role="tablist" aria-label="Currency for the amount">
                <button type="button" role="tab" aria-selected={local} onClick={() => { setInLocal(true); setAmount(""); }}>{fiat.toUpperCase()}</button>
                <button type="button" role="tab" aria-selected={!local} onClick={() => { setInLocal(false); setAmount(""); }}>USD</button>
              </div>
            )}
          </div>
          <input id="need-amount" className="input input-money" inputMode={local && fiatInfo(fiat).decimals === 0 ? "numeric" : "decimal"} placeholder={local ? "e.g. 120000" : "0.00"} value={amount}
            onChange={(e) => setAmount(local ? e.target.value : e.target.value.replace(",", "."))} />
          {local && neededCentsPreview !== null && typed !== null ? (
            <span className="help num">
              Saved as {formatFiat(typed, fiat)} (≈ ${usdFromCents(neededCentsPreview)} today) · $1 ≈ {formatFiat(fiatPerUsd(snap, fiat), fiat)} · <CgAttribution />
            </span>
          ) : (
            <span className="help">Exact cost of the need.</span>
          )}
        </div>

        <div className="field">
          <span className="label">Proof photos (up to {MAX_IMAGES})</span>
          <span className="help">An invoice, school fee slip, prescription or quote. Cover ID numbers and addresses before uploading.</span>
          <div className="row-wrap">
            {files.map((f, i) => (
              <div key={f.url} style={{ position: "relative" }}>
                <img src={f.url} alt={`Selected photo ${i + 1}`} style={{ width: 84, height: 84, objectFit: "cover", borderRadius: 14 }} />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Remove photo"
                  style={{ position: "absolute", top: -8, right: -8, width: 28, height: 28, background: "var(--surface-2)" }}
                  onClick={() => setFiles(files.filter((_, j) => j !== i))}
                >
                  <IconX size={16} />
                </button>
              </div>
            ))}
            {files.length < MAX_IMAGES && (
              <label className="btn" style={{ width: 84, height: 84, borderRadius: 14, padding: 0 }}>
                <IconImage />
                <span className="sr-only">Add photos</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => addFiles(e.target.files)} />
              </label>
            )}
          </div>
        </div>

        <label className="field">
          <span className="label">A note for your givers (optional)</span>
          <input className="input" maxLength={280} placeholder="Shown to each giver right after they help you." value={thanks} onChange={(e) => setThanks(e.target.value)} />
        </label>

        {error && <p className="alert alert-danger" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy || profile?.suspended}>
          {busy ? (<><span className="spinner" aria-hidden="true" /> {status}</>) : "Share wish"}
        </button>
        <p className="help center">By sharing you confirm the need is real and the proof is yours. False wishes are removed and reported.</p>
      </form>
    </>
  );
}
