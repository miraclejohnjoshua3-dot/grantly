import { Link, Navigate } from "react-router-dom";
import { APP_NAME, CLUSTER, TAGLINE } from "../config";
import { PoweredByCoinGecko } from "../components/LocalValue";
import { Avatar, ProgressBar, RankChip } from "../components/Bits";
import { IconCheck, IconGift, IconGlobe, IconHeart, IconLock, IconShield } from "../components/Icons";
import { Wordmark } from "../components/Logo";
import { useAuth } from "../lib/auth";
import { ThemeToggle } from "../lib/theme";

export default function Landing() {
  const { user, loading } = useAuth();
  if (!loading && user) return <Navigate to="/home" replace />;
  return (
    <div className="landing">
      <div className="landing-top">
      <nav className="landing-nav" aria-label="Site">
        <Wordmark />
        <PoweredByCoinGecko className="landing-tagline" />
        <span className="spacer" />
        <ThemeToggle />
        <Link to="/login" className="btn btn-ghost btn-sm">Sign in</Link>
        <Link to="/signup" className="btn btn-primary btn-sm">Join</Link>
      </nav>
      </div>

      <section className="hero">
        <div>
          <span className="eyebrow"><IconShield size={16} /> Direct, transparent, on-chain</span>
          <h1 className="hero-title">
            {TAGLINE.split(",")[0]},<br /><em>{TAGLINE.split(",").slice(1).join(",").trim() || "granted."}</em>
          </h1>
          <p className="hero-sub">
            {APP_NAME} connects people with real, specific needs to givers who want to help them directly.
            Every gift goes from one wallet to another on Solana, and anyone can verify it.
          </p>
          <div className="hero-cta">
            <Link to="/signup?role=giver" className="btn btn-primary"><IconGift size={20} /> Start giving</Link>
            <Link to="/signup?role=receiver" className="btn">Share a wish</Link>
          </div>
          <div className="trust-row">
            <span><IconCheck size={16} /> No platform cut on gifts</span>
            <span><IconLock size={16} /> Your keys stay on your device</span>
            <span><IconGlobe size={16} /> Verifiable on Solana Explorer</span>
          </div>
        </div>

        <div className="hero-visual" aria-hidden="true">
          <div className="mock-card stack">
            <div className="row">
              <Avatar name="Amaka Nwosu" size={40} />
              <div>
                <strong>Amaka Nwosu</strong>
                <div className="small muted">Lagos · 2h</div>
              </div>
              <span className="spacer" />
              <span className="chip">Example</span>
            </div>
            <p>Final-year nursing exam fee due on Friday. I have the receipt and my school ID attached. Any help means I sit the exam.</p>
            <ProgressBar value={0.72} label="Example progress" />
            <div className="row small">
              <strong className="num">$86.40</strong><span className="muted">of $120.00</span>
              <span className="spacer" />
              <span className="muted num">9 givers</span>
            </div>
          </div>
          <div className="mock-card row">
            <span className="feature-icon" style={{ margin: 0, color: "var(--accent-text)" }}><IconHeart /></span>
            <div>
              <strong>Gift confirmed</strong>
              <div className="small muted">≈ $25.00 in SOL · Anonymous Giver</div>
            </div>
            <span className="spacer" />
            <RankChip rankId="kindred" />
          </div>
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">Dignity first</h2>
        <p className="section-lead">
          People who ask are not charity cases. They are students, parents, nurses and traders with a specific
          need and a plan. {APP_NAME} lets them say so plainly, show proof, and receive help without a middleman.
        </p>
        <div className="feature-grid">
          <div className="feature">
            <div className="feature-icon"><IconGift /></div>
            <h3>Specific wishes</h3>
            <p>Each wish has a clear amount and supporting photos, so givers know exactly what they are funding.</p>
          </div>
          <div className="feature">
            <div className="feature-icon"><IconGlobe /></div>
            <h3>Wallet to wallet</h3>
            <p>Gifts move in SOL on Solana, valued in dollars when you give. Every transfer has a public receipt anyone can check.</p>
          </div>
          <div className="feature">
            <div className="feature-icon"><IconShield /></div>
            <h3>Safety built in</h3>
            <p>Community reports, moderator review, rate limits and withdrawal checks keep the space honest.</p>
          </div>
          <div className="feature">
            <div className="feature-icon"><IconLock /></div>
            <h3>Your keys, your choice</h3>
            <p>Your wallet is created and encrypted on your own device. We never see your keys. Open it in Phantom or Solflare any time.</p>
          </div>
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">How it works</h2>
        <div className="steps">
          <div className="step"><h3>Create your account</h3><p className="muted">Choose to give or to share a wish. Your wallet is created on your device; back up its 12 words.</p></div>
          <div className="step"><h3>Share or discover</h3><p className="muted">Receivers post a wish with proof. Givers browse a calm, simple feed.</p></div>
          <div className="step"><h3>Give in seconds</h3><p className="muted">Top up with SOL from any exchange, tap Give, pick $1, $5 or $10. Fees are a fraction of a cent.</p></div>
          <div className="step"><h3>See the difference</h3><p className="muted">Receivers post thank-yous and updates, straight to the people who helped.</p></div>
        </div>
      </section>

      <section className="section center" style={{ display: "grid", justifyItems: "center", gap: 18 }}>
        <p className="quote">"One wish at a time, we lift each other."</p>
        <Link to="/signup" className="btn btn-primary">Join {APP_NAME}</Link>
      </section>

      <footer className="footer">
        <div className="footer-inner">
          <span>© {new Date().getFullYear()} {APP_NAME}. Gifts are final once confirmed on-chain.</span>
          <span>Network: {CLUSTER.label}{CLUSTER.testFundsOnly ? " (test SOL only)" : ""}</span>
        </div>
      </footer>
    </div>
  );
}
