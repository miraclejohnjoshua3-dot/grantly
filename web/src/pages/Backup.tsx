/** Step right after signup: write down the 12 words, then prove it by picking 3 of them. */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { TopBar } from "../components/Layout";
import { PasswordModal } from "../components/PasswordModal";
import { IconLock } from "../components/Icons";
import { useAuth } from "../lib/auth";
import { markBackedUp, revealPhrase, takePendingBackup } from "../lib/vault";

export default function Backup() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [phrase, setPhrase] = useState<string | null>(() => (user ? takePendingBackup(user.uid) : null));
  const [askPw, setAskPw] = useState(false);
  const [step, setStep] = useState<"show" | "check">("show");
  const [answers, setAnswers] = useState<string[]>(["", "", ""]);
  const [error, setError] = useState<string | null>(null);
  const words = phrase?.split(" ") ?? [];
  const picks = useMemo(() => {
    const idx = new Set<number>();
    while (idx.size < 3) idx.add(Math.floor(Math.random() * 12));
    return [...idx].sort((a, b) => a - b);
  }, []);

  async function finish() {
    if (!user) return;
    const ok = picks.every((p, i) => answers[i].trim().toLowerCase() === words[p]);
    if (!ok) return setError("Those words don't match. Check your paper copy and try again.");
    await markBackedUp(user.uid);
    setPhrase(null);
    nav("/wallet", { replace: true });
  }

  return (
    <>
      <TopBar title="Back up your wallet" />
      <div className="page-pad stack-lg">
        <div className="danger-card stack">
          <div className="row"><span className="feature-icon danger" style={{ margin: 0 }}><IconLock /></span><h2>Your 12 words are your wallet</h2></div>
          <ul>
            <li>Your wallet was created on this device. We only store an encrypted copy that your password unlocks.</li>
            <li><strong>If you forget your password and don't have these 12 words, your funds are lost for good.</strong> Nobody, including us, can recover them.</li>
            <li>Write the words on paper, in order. Never screenshot, email or share them. Staff will never ask for them.</li>
          </ul>
        </div>

        {!phrase ? (
          <button className="btn btn-primary btn-block" onClick={() => setAskPw(true)}>Show my recovery phrase</button>
        ) : step === "show" ? (
          <>
            <div className="seed-grid">{words.map((w, i) => <div key={i} className="seed-word"><span className="num">{i + 1}</span>{w}</div>)}</div>
            <p className="help">Works in Phantom and Solflare too ("Import recovery phrase").</p>
            <button className="btn btn-primary btn-block" onClick={() => setStep("check")}>I've written them down</button>
          </>
        ) : (
          <div className="card stack">
            <h3>Quick check</h3>
            <div className="word-check">
              {picks.map((p, i) => (
                <label key={p} className="field">
                  <span className="label">Word #{p + 1}</span>
                  <input className="input mono" autoCapitalize="none" autoComplete="off" spellCheck={false} value={answers[i]} onChange={(e) => setAnswers(answers.map((a, j) => (j === i ? e.target.value : a)))} />
                </label>
              ))}
            </div>
            {error && <p className="error-text" role="alert">{error}</p>}
            <div className="row">
              <button className="btn btn-ghost btn-sm" onClick={() => setStep("show")}>Show words again</button>
              <span className="spacer" />
              <button className="btn btn-primary btn-sm" onClick={finish} disabled={answers.some((a) => !a.trim())}>Confirm backup</button>
            </div>
          </div>
        )}
        <button className="btn btn-ghost btn-sm" onClick={() => nav("/home")}>Remind me later</button>
      </div>
      {askPw && user && (
        <PasswordModal
          reason="Your phrase is decrypted on this device only."
          action="Show phrase"
          onCancel={() => setAskPw(false)}
          onSubmit={async (pw) => {
            setPhrase(await revealPhrase(user.uid, pw));
            setAskPw(false);
          }}
        />
      )}
    </>
  );
}
