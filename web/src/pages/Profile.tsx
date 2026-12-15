import { EmailAuthProvider, reauthenticateWithCredential, signOut, updatePassword } from "firebase/auth";
import { collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { Avatar, AwardGrid, BadgeGrid, EmptyState, RankChip, RankProgress, Toast, VerifiedTick } from "../components/Bits";
import { IconSparkle } from "../components/Icons";
import { TopBar } from "../components/Layout";
import { PostCard } from "../components/PostCard";
import { CgAttribution, CurrencyButton, PriceStatus } from "../components/LocalValue";
import { FeedSkeleton, ProfileSkeleton } from "../components/Skeleton";
import { useGiveFlow } from "../components/useGiveFlow";
import { auth, db } from "../firebase";
import { useAuth, type Profile as ProfileT } from "../lib/auth";
import { usdFromCents } from "../lib/format";
import { AVATAR_IMAGE, imageToDataUrl } from "../lib/image";
import { reencrypt, restoreBlob } from "../lib/vault";
import type { GiverStatsDoc, Post } from "../lib/types";
import PasswordInput from "../components/PasswordInput";

function currentStreak(s: GiverStatsDoc | null): number {
  if (!s?.lastGiveDay || !s.streakDays) return 0;
  const lagosToday = new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() + 3600_000 - 86_400_000).toISOString().slice(0, 10);
  return s.lastGiveDay === lagosToday || s.lastGiveDay === yesterday ? s.streakDays : 0;
}

export default function Profile() {
  const { uid = "" } = useParams();
  const { user, profile: me } = useAuth();
  const isMe = user?.uid === uid;
  const [p, setP] = useState<ProfileT | null | undefined>(undefined);
  const [stats, setStats] = useState<GiverStatsDoc | null>(null);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const clearToast = useCallback(() => setToast(null), []);
  const { openGive, openReport, ui } = useGiveFlow();

  useEffect(() => onSnapshot(doc(db, "users", uid), (s) => setP(s.exists() ? ({ uid: s.id, ...s.data() } as ProfileT) : null), () => setP(null)), [uid]);
  useEffect(() => {
    if (!isMe) return;
    return onSnapshot(doc(db, "giverStats", uid), (s) => setStats((s.data() as GiverStatsDoc) ?? {}), () => setStats({}));
  }, [uid, isMe]);
  useEffect(() => {
    if (!p || p.role !== "receiver") return;
    const q = isMe
      ? query(collection(db, "posts"), where("authorId", "==", uid), orderBy("createdAt", "desc"), limit(30))
      : query(collection(db, "posts"), where("authorId", "==", uid), where("hidden", "==", false), orderBy("createdAt", "desc"), limit(30));
    return onSnapshot(q, (s) => setPosts(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Post)), () => setPosts([]));
  }, [p, uid, isMe]);

  if (p === undefined) return (<><TopBar title="Profile" back /><ProfileSkeleton /></>);
  if (p === null) return (<><TopBar title="Profile" back /><EmptyState icon={<IconSparkle />} title="Profile not found" /></>);

  const isGiver = p.role === "giver";
  const total = stats?.totalGivenCents ?? 0;

  return (
    <>
      <TopBar title={p.fullName} back={!isMe} />
      <div className="cover" />
      <div className="profile-head stack">
        <Avatar name={p.fullName} url={p.avatarUrl} size={84} />
        <div>
          <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
            <h2 style={{ fontSize: "1.5rem" }} className="name-line">{p.fullName}{p.verified && <VerifiedTick size={22} />}</h2>
            {isGiver && <RankChip rankId={isMe ? undefined : p.rank} cents={isMe ? total : undefined} large />}
          </div>
          <div className="small muted">{isGiver ? "Giver" : "Shares wishes"}</div>
        </div>
        {p.bio && <p>{p.bio}</p>}

        {isGiver && isMe && stats && (
          <>
            <div className="stat-grid">
              <div className="stat"><span className="money num">${usdFromCents(total)}</span><span className="label-sm">Total given (USD at time of gift)</span></div>
              <div className="stat"><span className="big num">{stats.wishesGranted ?? 0}</span><span className="label-sm">Wishes granted</span></div>
              <div className="stat"><span className="big num">{currentStreak(stats)}🔥</span><span className="label-sm">Day streak</span></div>
            </div>
            <div className="card"><RankProgress cents={total} /></div>
          </>
        )}

        {(p.awards?.length ?? 0) > 0 && (
          <section className="stack">
            <h3>Honours</h3>
            <AwardGrid ids={p.awards ?? []} />
          </section>
        )}

        {isGiver && (
          <section className="stack">
            <h3>Badges</h3>
            {(p.badges?.length ?? 0) === 0 && !isMe ? <p className="small muted">No badges yet.</p> : <BadgeGrid earned={p.badges ?? []} showLocked={isMe} />}
          </section>
        )}

        {isMe && <Settings me={me ?? p} onToast={setToast} />}
      </div>

      {p.role === "receiver" && (
        <section>
          <h3 className="page-pad" style={{ paddingBottom: 0 }}>Wishes</h3>
          {(posts?.length ?? 0) > 0 && (
            <>
              <div className="page-pad row" style={{ justifyContent: "space-between", gap: 8, paddingTop: 8, paddingBottom: 0 }}>
                <CgAttribution />
                <CurrencyButton />
              </div>
              <PriceStatus className="feed-price-status" />
            </>
          )}
          {posts === null && <FeedSkeleton />}
          {posts?.length === 0 && (
            <EmptyState icon={<IconSparkle />} title={isMe ? "You haven't shared a wish yet" : "No wishes yet"} action={isMe ? <Link to="/compose" className="btn btn-primary">Share a wish</Link> : undefined}>
              {isMe ? "Be specific and add proof. Clear wishes are granted faster." : undefined}
            </EmptyState>
          )}
          {posts?.map((post) => (
            <PostCard key={post.id} post={post} canGive={me?.role === "giver" && !isMe} onGive={openGive} onReport={!isMe ? openReport : undefined} />
          ))}
        </section>
      )}
      {ui}
      <Toast message={toast} onDone={clearToast} />
    </>
  );
}

function Settings({ me, onToast }: { me: ProfileT; onToast: (m: string) => void }) {
  const { user, isAdmin } = useAuth();
  const [name, setName] = useState(me.fullName);
  const [bio, setBio] = useState(me.bio ?? "");
  const [busy, setBusy] = useState(false);
  const [visBusy, setVisBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    setBusy(true);
    try {
      await updateDoc(doc(db, "users", user.uid), { fullName: name.trim(), bio: bio.trim(), avatarUrl: me.avatarUrl ?? null, updatedAt: serverTimestamp() });
      onToast("Profile saved");
    } catch {
      onToast("Could not save. Names must be 2–60 characters.");
    } finally {
      setBusy(false);
    }
  }

  async function uploadAvatar(file: File | undefined) {
    if (!file || !user) return;
    try {
      const url = await imageToDataUrl(file, AVATAR_IMAGE.maxSide, AVATAR_IMAGE.quality, AVATAR_IMAGE.maxChars);
      await updateDoc(doc(db, "users", user.uid), { fullName: me.fullName, bio: me.bio ?? "", avatarUrl: url, updatedAt: serverTimestamp() });
      onToast("Photo updated");
    } catch (e) {
      onToast(e instanceof Error ? e.message : "Could not upload photo.");
    }
  }

  async function toggleVisibility() {
    if (!user) return;
    setVisBusy(true);
    try {
      await updateDoc(doc(db, "users", user.uid), { publicGiving: !me.publicGiving, updatedAt: serverTimestamp() });
    } catch {
      onToast("Could not update this setting.");
    } finally {
      setVisBusy(false);
    }
  }

  return (
    <section className="stack-lg" style={{ marginTop: 8 }}>
      <form className="card stack" onSubmit={save}>
        <h3>Edit profile</h3>
        <label className="btn btn-sm" style={{ alignSelf: "flex-start" }}>
          Change photo
          <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => uploadAvatar(e.target.files?.[0])} />
        </label>
        <label className="field"><span className="label">Full name</span><input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
        <label className="field"><span className="label">Bio</span><textarea className="input" maxLength={280} value={bio} onChange={(e) => setBio(e.target.value)} style={{ minHeight: 80 }} /></label>
        <button className="btn btn-primary btn-sm" style={{ alignSelf: "flex-end" }} disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </form>

      {me.role === "giver" && (
        <div className="card row">
          <div>
            <strong>Show my name when I give</strong>
            <div className="small muted">{me.publicGiving ? "Your name appears on gifts and Top Givers." : "You appear as \u201cAnonymous Giver\u201d (default)."}</div>
          </div>
          <span className="spacer" />
          <button className={`btn btn-sm ${me.publicGiving ? "btn-primary" : ""}`} role="switch" aria-checked={me.publicGiving} onClick={toggleVisibility} disabled={visBusy}>
            {me.publicGiving ? "On" : "Off"}
          </button>
        </div>
      )}

      <ChangePassword onToast={onToast} />

      <div className="row-wrap">
        {isAdmin && <Link to="/admin" className="btn btn-sm">Admin</Link>}
        <span className="spacer" />
        <button className="btn btn-ghost btn-sm" onClick={() => signOut(auth)}>Sign out</button>
      </div>
      {!user?.emailVerified && <p className="small muted">Tip: verify your email from the link we sent you. It helps keep your account safe.</p>}
    </section>
  );
}

/** Changing the password also re-encrypts the wallet on this device (old password -> new password). */
function ChangePassword({ onToast }: { onToast: (m: string) => void }) {
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const u = auth.currentUser;
    if (!u?.email) return;
    if (next.length < 8) return setError("Use at least 8 characters.");
    setBusy(true);
    setError(null);
    try {
      await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, cur));
      const { prev } = await reencrypt(u.uid, cur, next);
      try {
        await updatePassword(u, next);
      } catch (err) {
        await restoreBlob(u.uid, prev); // keep wallet and sign-in password in step
        throw err;
      }
      setCur("");
      setNext("");
      onToast("Password changed. Your wallet is now locked with the new password.");
    } catch (err) {
      const code = (err as { code?: string }).code ?? "";
      setError(code.includes("invalid-credential") || code.includes("wrong-password") ? "Your current password is not right." : err instanceof Error ? err.message : "Could not change password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card stack" onSubmit={submit}>
      <h3>Change password</h3>
      <p className="small muted">Your wallet is re-encrypted with the new password on this device.</p>
      <label className="field"><span className="label">Current password</span><PasswordInput autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></label>
      <label className="field"><span className="label">New password</span><PasswordInput autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></label>
      {error && <p className="error-text" role="alert">{error}</p>}
      <button className="btn btn-sm" style={{ alignSelf: "flex-end" }} disabled={busy || !cur || !next}>{busy ? "Updating…" : "Change password"}</button>
    </form>
  );
}
