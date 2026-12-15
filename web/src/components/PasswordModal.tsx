/** Ask for the account password. The password unlocks the wallet locally; it is never sent anywhere new. */
import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { WrongPasswordError } from "../lib/walletCrypto";
import { IconLock } from "./Icons";
import PasswordInput from "./PasswordInput";

export function PasswordModal({
  title = "Confirm it's you",
  reason,
  action = "Confirm",
  onSubmit,
  onCancel,
  children,
}: {
  title?: string;
  reason: string;
  action?: string;
  onSubmit: (password: string) => Promise<void>;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit(password);
    } catch (err) {
      setWrong(err instanceof WrongPasswordError);
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sheet-backdrop" onClick={busy ? undefined : onCancel}>
      <form className="sheet stack" onClick={(e) => e.stopPropagation()} onSubmit={submit} aria-labelledby="pw-title">
        <div className="sheet-grip" />
        <div className="row">
          <span className="feature-icon" style={{ margin: 0 }}><IconLock /></span>
          <div>
            <h2 id="pw-title">{title}</h2>
            <p className="small muted">{reason}</p>
          </div>
        </div>
        {children}
        <label className="field">
          <span className="label">Password</span>
          <PasswordInput autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus required />
        </label>
        {error && (
          <p className="error-text" role="alert">
            {error} {wrong && <><br /><Link to="/wallet/restore">Reset your password recently? Restore your wallet</Link>.</>}
          </p>
        )}
        <div className="row">
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
          <span className="spacer" />
          <button className="btn btn-primary" disabled={busy || !password}>{busy ? (<><span className="spinner" /> Unlocking…</>) : action}</button>
        </div>
      </form>
    </div>
  );
}
