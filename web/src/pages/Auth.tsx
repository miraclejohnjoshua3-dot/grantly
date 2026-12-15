import { createUserWithEmailAndPassword, EmailAuthProvider, reauthenticateWithCredential, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, updateProfile } from "firebase/auth";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { APP_NAME } from "../config";
import { Wordmark } from "../components/Logo";
import { auth } from "../firebase";
import { toApiError } from "../lib/api";
import { createWallet, saveNewAccount } from "../lib/vault";
import { useAuth } from "../lib/auth";
import { ThemeToggle } from "../lib/theme";
import PasswordInput from "../components/PasswordInput";

function authMessage(e: unknown): string {
  const code = (e as { code?: string }).code ?? "";
  if (code.includes("email-already-in-use")) return "An account with this email already exists. Try signing in.";
  if (code.includes("invalid-email")) return "That email address does not look right.";
  if (code.includes("weak-password")) return "Use a stronger password: at least 8 characters.";
  if (code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found")) return "Email or password is incorrect.";
  if (code.includes("too-many-requests")) return "Too many attempts. Please wait a few minutes.";
  if (code.includes("network")) return "No connection. Check your internet and try again.";
  return toApiError(e).message;
}

export function Login() {
  const { user, profile, loading } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (!loading && user) return <Navigate to={profile ? "/home" : "/signup"} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      nav("/home");
    } catch (err) {
      setError(authMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (!email.trim()) return setError("Enter your email first, then tap Forgot password.");
    const ok = confirm(
      "Resetting your password does NOT recover your wallet.\n\nYour wallet is encrypted with your current password on your device. After a reset you'll need your 12-word recovery phrase (or your old password) to unlock it again.\n\nSend the reset email?",
    );
    if (!ok) return;
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setInfo("If that email has an account, a reset link is on its way. After resetting, open Wallet and choose Restore with your recovery phrase.");
    } catch (err) {
      setError(authMessage(err));
    }
  }

  return (
    <div className="auth-wrap">
      <ThemeToggle className="icon-btn theme-corner" />
      <form className="card auth-card stack-lg" onSubmit={submit}>
        <Wordmark />
        <div>
          <h1 style={{ fontSize: "1.8rem" }}>Welcome back</h1>
          <p className="muted">Sign in to continue to {APP_NAME}.</p>
        </div>
        <label className="field">
          <span className="label">Email</span>
          <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label className="field">
          <span className="label">Password</span>
          <PasswordInput autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <p className="alert alert-danger" role="alert">{error}</p>}
        {info && <p className="alert alert-ok">{info}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <div className="row small">
          <button type="button" className="btn btn-ghost btn-sm" onClick={reset}>Forgot password?</button>
          <span className="spacer" />
          <Link to="/signup">Create an account</Link>
        </div>
      </form>
    </div>
  );
}

export function Signup() {
  const { user, profile, loading } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [fullName, setFullName] = useState(user?.displayName ?? "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"giver" | "receiver">(params.get("role") === "receiver" ? "receiver" : "giver");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!loading && user && profile) return <Navigate to="/home" replace />;
  const finishing = Boolean(user); // signed in but profile not created yet

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (fullName.trim().length < 2) return setError("Please enter your full name.");
    if (password.length < 8) return setError("Use at least 8 characters for your password.");
    setBusy(true);
    try {
      let u = auth.currentUser;
      if (!finishing || !u) {
        setStep("Creating your account…");
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, { displayName: fullName.trim() });
        sendEmailVerification(cred.user).catch(() => undefined);
        u = cred.user;
      } else {
        // Finishing setup: confirm the password, because it is what encrypts the wallet.
        await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email ?? "", password));
      }
      setStep("Creating your wallet on this device…");
      const w = await createWallet(u.uid, password);
      await saveNewAccount(u.uid, { fullName: fullName.trim().replace(/\s+/g, " "), role, email: u.email }, w);
      nav("/wallet/backup", { replace: true });
    } catch (err) {
      setError(authMessage(err));
    } finally {
      setBusy(false);
      setStep(null);
    }
  }

  return (
    <div className="auth-wrap">
      <ThemeToggle className="icon-btn theme-corner" />
      <form className="card auth-card stack-lg" onSubmit={submit}>
        <Wordmark />
        <div>
          <h1 style={{ fontSize: "1.8rem" }}>{finishing ? "Finish setting up" : `Join ${APP_NAME}`}</h1>
          <p className="muted">{finishing ? "One last step and you're in." : "It takes less than a minute."}</p>
        </div>

        <div className="field">
          <span className="label">I'm joining to…</span>
          <div className="role-pick">
            <button type="button" className="role-option" aria-pressed={role === "giver"} onClick={() => setRole("giver")}>
              <strong>Give</strong>
              <span className="small muted">Grant wishes for people with real needs.</span>
            </button>
            <button type="button" className="role-option" aria-pressed={role === "receiver"} onClick={() => setRole("receiver")}>
              <strong>Share a wish</strong>
              <span className="small muted">Ask for help with a specific need.</span>
            </button>
          </div>
          <span className="help">You can't switch roles later, so pick the one that fits you.</span>
        </div>

        <label className="field">
          <span className="label">Full name</span>
          <input className="input" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={60} required />
        </label>
        {!finishing && (
          <label className="field">
            <span className="label">Email</span>
            <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
        )}
        <label className="field">
          <span className="label">Password</span>
          <PasswordInput autoComplete={finishing ? "current-password" : "new-password"} minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
          <span className="help">At least 8 characters. It also locks your wallet on this device: we never see your keys, so we can't recover them for you.</span>
        </label>
        {error && <p className="alert alert-danger" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? (<><span className="spinner" aria-hidden="true" /> {step}</>) : finishing ? "Finish" : "Create account"}
        </button>
        {!finishing && <p className="small muted center">Already have an account? <Link to="/login">Sign in</Link></p>}
      </form>
    </div>
  );
}
