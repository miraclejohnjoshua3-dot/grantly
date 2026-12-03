import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { useState, type FormEvent } from "react";
import { db } from "../firebase";
import { useAuth } from "../lib/auth";
import type { Post } from "../lib/types";

const REASONS = ["Looks fake or misleading", "Proof doesn't match the story", "Harassment or hateful content", "Asking for personal details", "Other"];

export function ReportSheet({ post, onClose, onDone }: { post: Post; onClose: () => void; onDone: () => void }) {
  const { user } = useAuth();
  const [reason, setReason] = useState(REASONS[0]);
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    setBusy(true);
    try {
      await addDoc(collection(db, "reports"), {
        postId: post.id,
        reporterId: user.uid,
        reason: `${reason}${detail.trim() ? `: ${detail.trim()}` : ""}`.slice(0, 500),
        createdAt: serverTimestamp(),
      });
      onDone();
    } catch {
      setError("Could not send the report. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet stack" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="sheet-grip" />
        <h2>Report this wish</h2>
        <p className="small muted">Reports are private. Our moderators review every one.</p>
        <div className="stack" role="radiogroup">
          {REASONS.map((r) => (
            <label key={r} className="row" style={{ cursor: "pointer" }}>
              <input type="radio" name="reason" checked={reason === r} onChange={() => setReason(r)} /> {r}
            </label>
          ))}
        </div>
        <textarea className="input" placeholder="Anything else we should know? (optional)" maxLength={400} value={detail} onChange={(e) => setDetail(e.target.value)} />
        {error && <p className="error-text">{error}</p>}
        <div className="row">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <span className="spacer" />
          <button className="btn btn-danger" disabled={busy}>{busy ? "Sending…" : "Send report"}</button>
        </div>
      </form>
    </div>
  );
}
