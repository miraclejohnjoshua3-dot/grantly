/** After a password reset the stored wallet is still locked with the OLD password. Re-lock it under the current one. */
import { EmailAuthProvider, reauthenticateWithCredential } from "firebase/auth";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { TopBar } from "../components/Layout";
import { auth } from "../firebase";
import { useAuth } from "../lib/auth";
import { reencrypt, restoreWithPhrase } from "../lib/vault";
import PasswordInput from "../components/PasswordInput";

export default function RestoreWallet() {
  const { user, profile } = useAuth();
  const nav = useNavigate();
  const [mode, setMode] = useState<"phrase" | "old">("phrase");
  const [phrase, setPhrase] = useState("");
  const [oldPw, setOldPw] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!user?.email || !profile) return;
    setBusy(true);
    setError(null);
    try {
      // Prove the current password first, so the wallet ends up locked with the password you sign in with.
      await reauthenticateWithCredential(auth.currentUser!, EmailAuthProvider.credential(user.email, password));
      if (mode === "phrase") await restoreWithPhrase(user.uid, phrase, password, profile.address);
      else await reencrypt(user.uid, oldPw, password);
      nav("/wallet", { replace: true });
    } catch (err) {
      const code = (err as { code?: string }).code ?? "";
      setError(code.includes("auth/") ? "Your current password is not right." : err instanceof Error ? err.message : "Could not restore.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <TopBar title="Restore wallet" back />
      <form className="page-pad stack-lg" onSubmit={submit}>
        <p className="muted">Use this if you reset your password. Your wallet is still locked with your old password; restore it with your recovery phrase or your old password.</p>
        <div className="segmented" role="tablist">
          <button type="button" role="tab" aria-selected={mode === "phrase"} onClick={() => setMode("phrase")}>Recovery phrase</button>
          <button type="button" role="tab" aria-selected={mode === "old"} onClick={() => setMode("old")}>Old password</button>
        </div>
        {mode === "phrase" ? (
          <label className="field">
            <span className="label">Your 12 words, in order</span>
            <textarea className="input mono" autoCapitalize="none" autoComplete="off" spellCheck={false} value={phrase} onChange={(e) => setPhrase(e.target.value)} />
            <span className="help">Checked on this device against your account's address. Never sent anywhere.</span>
          </label>
        ) : (
          <label className="field">
            <span className="label">Old password</span>
            <PasswordInput autoComplete="off" value={oldPw} onChange={(e) => setOldPw(e.target.value)} />
          </label>
        )}
        <label className="field">
          <span className="label">Current password (the one you sign in with)</span>
          <PasswordInput autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <p className="alert alert-danger" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy || !password}>{busy ? "Restoring…" : "Restore wallet"}</button>
      </form>
    </>
  );
}
