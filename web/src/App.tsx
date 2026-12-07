import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { APP_NAME, TAGLINE } from "./config";
import { Layout } from "./components/Layout";
import { DeferredSplash, Splash } from "./components/Splash";
import { RouteReady, TopProgressProvider } from "./components/TopProgress";
import { firebaseConfigured } from "./firebase";
import { AuthProvider, useAuth } from "./lib/auth";
import { ThemeToggle } from "./lib/theme";
import { LocalValueProvider } from "./lib/localValue";

// Each page is its own chunk: fast first load on slow mobile data.
const Landing = lazy(() => import("./pages/Landing"));
const Login = lazy(() => import("./pages/Auth").then((m) => ({ default: m.Login })));
const Signup = lazy(() => import("./pages/Auth").then((m) => ({ default: m.Signup })));
const Feed = lazy(() => import("./pages/Feed"));
const Compose = lazy(() => import("./pages/Compose"));
const PostPage = lazy(() => import("./pages/PostPage"));
const Wallet = lazy(() => import("./pages/Wallet"));
const RevealSeed = lazy(() => import("./pages/RevealSeed"));
const Backup = lazy(() => import("./pages/Backup"));
const RestoreWallet = lazy(() => import("./pages/RestoreWallet"));
const Profile = lazy(() => import("./pages/Profile"));
const Notifications = lazy(() => import("./pages/Notifications"));
const TopGivers = lazy(() => import("./pages/TopGivers"));
const Admin = lazy(() => import("./pages/Admin"));
const NotFound = lazy(() => import("./pages/NotFound"));
const DevPreview = import.meta.env.DEV ? lazy(() => import("./pages/DevPreview")) : null;
const DevDashboard = import.meta.env.DEV ? lazy(() => import("./pages/DevDashboard")) : null;
const DevAuth = import.meta.env.DEV ? lazy(() => import("./pages/DevDashboard").then((m) => ({ default: m.DevAuth }))) : null;
const DevCompose = import.meta.env.DEV ? lazy(() => import("./pages/DevDashboard").then((m) => ({ default: m.DevCompose }))) : null;
const DevGive = import.meta.env.DEV ? lazy(() => import("./pages/DevDashboard").then((m) => ({ default: m.DevGive }))) : null;
const DevTokens = import.meta.env.DEV ? lazy(() => import("./pages/DevDashboard").then((m) => ({ default: m.DevTokens }))) : null;
const DevGiveUsdc = import.meta.env.DEV ? lazy(() => import("./pages/DevDashboard").then((m) => ({ default: m.DevGiveUsdc }))) : null;
const DevReceipt = import.meta.env.DEV ? lazy(() => import("./pages/DevDashboard").then((m) => ({ default: m.DevReceipt }))) : null;

const MIN_SPLASH_MS = 600;

function Page({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<DeferredSplash />}>
      <RouteReady />
      {children}
    </Suspense>
  );
}

function RequireProfile({ children }: { children: ReactNode }) {
  const { user, profile, loading } = useAuth();
  const loc = useLocation();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (!profile) return <Navigate to="/signup" replace />;
  return <>{children}</>;
}

function ScrollTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function Shell() {
  const { loading } = useAuth();
  const [minElapsed, setMinElapsed] = useState(false);
  useEffect(() => {
    document.title = `${APP_NAME} · ${TAGLINE}`;
    const t = setTimeout(() => setMinElapsed(true), MIN_SPLASH_MS);
    return () => clearTimeout(t);
  }, []);
  const booting = loading || !minElapsed;

  return (
    <TopProgressProvider>
      <ScrollTop />
      <Splash show={booting} />
      {!loading && (
        <Routes>
          <Route path="/" element={<Page><Landing /></Page>} />
          <Route path="/login" element={<Page><Login /></Page>} />
          <Route path="/signup" element={<Page><Signup /></Page>} />
          <Route element={<RequireProfile><Layout /></RequireProfile>}>
            <Route path="/home" element={<Page><Feed /></Page>} />
            <Route path="/compose" element={<Page><Compose /></Page>} />
            <Route path="/post/:id" element={<Page><PostPage /></Page>} />
            <Route path="/wallet" element={<Page><Wallet /></Page>} />
            <Route path="/wallet/seed" element={<Page><RevealSeed /></Page>} />
            <Route path="/wallet/backup" element={<Page><Backup /></Page>} />
            <Route path="/wallet/restore" element={<Page><RestoreWallet /></Page>} />
            <Route path="/u/:uid" element={<Page><Profile /></Page>} />
            <Route path="/notifications" element={<Page><Notifications /></Page>} />
            <Route path="/top" element={<Page><TopGivers /></Page>} />
            <Route path="/admin" element={<Page><Admin /></Page>} />
          </Route>
          {DevPreview && <Route path="/__preview" element={<Page><DevPreview /></Page>} />}
          {DevDashboard && DevAuth && DevGive && DevCompose && (
            <Route element={<Suspense fallback={null}><DevAuth><Layout /></DevAuth></Suspense>}>
              <Route path="/__dashboard" element={<Page><DevDashboard /></Page>} />
              <Route path="/__wallet" element={<Page><Wallet /></Page>} />
              <Route path="/__give" element={<Page><DevGive /></Page>} />
              <Route path="/__compose" element={<Page><DevCompose /></Page>} />
              {DevTokens && <Route path="/__tokens" element={<Page><DevTokens /></Page>} />}
              {DevGiveUsdc && <Route path="/__give-usdc" element={<Page><DevGiveUsdc /></Page>} />}
              {DevReceipt && <Route path="/__receipt" element={<Page><DevReceipt /></Page>} />}
            </Route>
          )}
          <Route path="*" element={<Page><NotFound /></Page>} />
        </Routes>
      )}
    </TopProgressProvider>
  );
}

export default function App() {
  if (!firebaseConfigured) {
    return (
      <div className="auth-wrap">
        <ThemeToggle className="icon-btn theme-corner" />
        <div className="card auth-card stack">
          <h2>Almost there</h2>
          <p className="muted">Firebase is not configured. Copy <span className="mono">web/.env.example</span> to <span className="mono">web/.env</span>, fill in your project's values, then rebuild.</p>
        </div>
      </div>
    );
  }
  return (
    <BrowserRouter>
      <AuthProvider>
        <LocalValueProvider>
          <Shell />
        </LocalValueProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
