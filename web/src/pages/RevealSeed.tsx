import { useEffect, useState } from "react";
import { APP_NAME } from "../config";
import { TopBar } from "../components/Layout";
import { IconEye, IconLock } from "../components/Icons";
import { PasswordModal } from "../components/PasswordModal";
import { useAuth } from "../lib/auth";
import { revealPhrase } from "../lib/vault";

export default function RevealSeed() {
  const { user } = useAuth();
  const [ack, setAck] = useState([false, false, false]);
  const [phrase, setPhrase] = useState<string | null>(null);
  const [hidden, setHidden] = useState(true);
  const [askPw, setAskPw] = useState(false);

  // Wipe the phrase from memory/screen when leaving or after 2 minutes.
  useEffect(() => {
    if (!phrase) return;
    const t = setTimeout(() => setPhrase(null), 120_000);
    return () => clearTimeout(t);
  }, [phrase]);

  const all = ack.every(Boolean);
  const words = phrase?.split(" ") ?? [];
  const items = [
    "Anyone who sees these 12 words can take everything in this wallet, forever. No one can undo it.",
    `${APP_NAME} staff will NEVER ask for this phrase. Anyone who asks is trying to steal from you.`,
    "Write it on paper and keep it somewhere safe. Never screenshot it, email it, or paste it in a chat.",
  ];

  return (
    <>
      <TopBar title="Recovery phrase" back />
      <div className="page-pad stack-lg">
        {!phrase ? (
          <>
            <div className="danger-card">
              <div className="row">
                <span className="feature-icon danger" style={{ margin: 0 }}><IconLock /></span>
                <h2>Stop and read this first</h2>
              </div>
              <p style={{ marginTop: 10 }}>
                Your recovery phrase is the master key to your wallet. You only need it to move your wallet to another app or to keep a personal backup.
              </p>
            </div>
            <div className="stack">
              {items.map((t, i) => (
                <label key={i} className="card row" style={{ alignItems: "flex-start", cursor: "pointer" }}>
                  <input type="checkbox" checked={ack[i]} onChange={(e) => setAck(ack.map((v, j) => (j === i ? e.target.checked : v)))} style={{ marginTop: 4, width: 20, height: 20 }} />
                  <span>{t}</span>
                </label>
              ))}
            </div>
            <p className="help">You'll re-enter your password. The phrase is decrypted on this device only; it is never sent anywhere.</p>
            <button className="btn btn-danger btn-block" disabled={!all} onClick={() => setAskPw(true)}>I understand, reveal my phrase</button>
          </>
        ) : (
          <>
            <div className="alert alert-danger small">Make sure nobody can see your screen. This page hides the phrase again in 2 minutes.</div>
            <div className={`seed-grid ${hidden ? "blurred" : ""}`} aria-hidden={hidden}>
              {words.map((w, i) => (
                <div key={i} className="seed-word"><span className="num">{i + 1}</span>{w}</div>
              ))}
            </div>
            <button className="btn" onClick={() => setHidden(!hidden)}><IconEye size={18} /> {hidden ? "Show words" : "Hide words"}</button>
            <button className="btn btn-primary" onClick={() => setPhrase(null)}>I've written it down</button>
            <p className="help">Works in Phantom and Solflare ("Import recovery phrase", path m/44'/501'/0'/0').</p>
          </>
        )}
      </div>
      {askPw && user && (
        <PasswordModal
          reason="Enter your password to decrypt your phrase on this device."
          action="Reveal"
          onCancel={() => setAskPw(false)}
          onSubmit={async (pw) => {
            setPhrase(await revealPhrase(user.uid, pw));
            setHidden(true);
            setAskPw(false);
          }}
        />
      )}
    </>
  );
}
