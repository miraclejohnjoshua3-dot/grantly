import { collection, doc, getDoc, limit, onSnapshot, orderBy, query, serverTimestamp, updateDoc, writeBatch } from "firebase/firestore";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { Avatar, Toast, VerifiedTick } from "../components/Bits";
import { AWARDS } from "../lib/awards";
import { invalidateUserFlags } from "../lib/userFlags";
import { TopBar } from "../components/Layout";
import { ListSkeleton } from "../components/Skeleton";
import { db } from "../firebase";
import { api, toApiError } from "../lib/api";
import { CLUSTER, SOLANA_RPC_URL, WORKER_URL } from "../config";
import { useAuth, type Profile } from "../lib/auth";
import { timeAgo, tsMillis, usdFromCents } from "../lib/format";
import type { Post } from "../lib/types";
import PasswordInput from "../components/PasswordInput";

interface Report {
  id: string;
  postId: string;
  reporterId: string;
  reason: string;
  createdAt?: { toMillis: () => number };
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Second lock on the Admin panel: an admin passcode, stored only as a salted hash in admins/{uid}. */
function AdminLock({ uid, onUnlock }: { uid: string; onUnlock: () => void }) {
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const snap = await getDoc(doc(db, "admins", uid));
      const want = snap.get("panelCodeHash") as string | undefined;
      const got = await sha256Hex("grantly-admin:" + uid + ":" + code);
      if (!want || got !== want) { setErr("Wrong admin passcode."); return; }
      sessionStorage.setItem("grantly-admin-unlocked", uid);
      onUnlock();
    } catch { setErr("Could not check the passcode. Try again."); }
    finally { setBusy(false); }
  }
  return (
    <>
      <TopBar title="Admin" />
      <form className="card auth-card stack-lg page-pad" onSubmit={submit}>
        <h2>Admin passcode</h2>
        <p className="small muted">Enter the admin passcode to open the panel.</p>
        <PasswordInput autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} required />
        {err && <p className="small" role="alert">{err}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? "Checking…" : "Unlock"}</button>
      </form>
    </>
  );
}

export default function Admin() {
  const { isAdmin, loading, user } = useAuth();
  const [unlocked, setUnlocked] = useState(() => !!user && sessionStorage.getItem("grantly-admin-unlocked") === user.uid);
  const [tab, setTab] = useState<"users" | "notify" | "reports" | "posts" | "status">("users");
  const [toast, setToast] = useState<string | null>(null);
  const clear = useCallback(() => setToast(null), []);
  if (!loading && !isAdmin) return <Navigate to="/home" replace />;
  if (!loading && user && !unlocked && sessionStorage.getItem("grantly-admin-unlocked") !== user.uid)
    return <AdminLock uid={user.uid} onUnlock={() => setUnlocked(true)} />;
  return (
    <>
      <TopBar title="Admin">
        <div className="tabs" role="tablist">
          {(["users", "notify", "reports", "posts", "status"] as const).map((t) => (
            <button key={t} className="tab" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>
          ))}
        </div>
      </TopBar>
      <p className="page-pad small muted">Admins can moderate content and accounts. By design, no admin tool can view recovery phrases or private keys.</p>
      {tab === "status" && <Status />}
      {tab === "reports" && <Reports />}
      {tab === "posts" && <Posts onToast={setToast} />}
      {tab === "users" && <Users onToast={setToast} />}
      {tab === "notify" && <Notify onToast={setToast} />}
      <Toast message={toast} onDone={clear} />
    </>
  );
}

function Status() {
  const [health, setHealth] = useState<string>("checking…");
  useEffect(() => {
    api.health().then((h) => setHealth(h.ok ? `OK · ${h.cluster} · ${h.project}` : "not OK")).catch((e) => setHealth(toApiError(e).message));
  }, []);
  return (
    <div className="page-pad stack">
      <div className="card stack">
        <div className="row"><strong>Network</strong><span className="spacer" /><span className={`chip ${CLUSTER.testFundsOnly ? "chip-warn" : "chip-ok"}`}>{CLUSTER.label}</span></div>
        <div><span className="label">RPC</span><div className="mono">{SOLANA_RPC_URL}</div></div>
      </div>
      <div className="card stack">
        <strong>Gift verifier (Cloudflare Worker)</strong>
        <div className="mono small">{WORKER_URL || "VITE_WORKER_URL not set"}</div>
        <div className="small">{health}</div>
      </div>
      <p className="small muted">Wallets are non-custodial: the app never holds keys or funds, so there is no hot wallet or gas tank to manage.</p>
    </div>
  );
}

function Reports() {
  const [items, setItems] = useState<Report[] | null>(null);
  useEffect(() => onSnapshot(query(collection(db, "reports"), orderBy("createdAt", "desc"), limit(50)), (s) => setItems(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Report)), () => setItems([])), []);
  if (!items) return <ListSkeleton />;
  if (items.length === 0) return <p className="page-pad muted">No reports. The community is in good shape.</p>;
  return (
    <>
      {items.map((r) => (
        <div key={r.id} className="notif" style={{ gridTemplateColumns: "1fr auto" }}>
          <div>
            <strong>{r.reason}</strong>
            <div className="small muted">{timeAgo(tsMillis(r.createdAt))} · post <Link to={`/post/${r.postId}`}>{r.postId.slice(0, 8)}</Link></div>
          </div>
          <Link className="btn btn-sm" to={`/post/${r.postId}`}>Review</Link>
        </div>
      ))}
    </>
  );
}

function Posts({ onToast }: { onToast: (m: string) => void }) {
  const { user } = useAuth();
  const [posts, setPosts] = useState<Post[] | null>(null);
  useEffect(() => onSnapshot(query(collection(db, "posts"), orderBy("createdAt", "desc"), limit(50)), (s) => setPosts(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Post)), () => setPosts([])), []);

  async function moderate(p: Post, patch: { hidden?: boolean; flagged?: boolean }) {
    const note = patch.hidden ? prompt("Reason (visible to admins only):", p.moderationNote ?? "") ?? "" : p.moderationNote ?? "";
    try {
      await updateDoc(doc(db, "posts", p.id), {
        hidden: patch.hidden ?? p.hidden,
        flagged: patch.flagged ?? p.flagged,
        moderationNote: note,
        moderatedAt: serverTimestamp(),
        moderatedBy: user!.uid,
      });
      onToast("Saved");
    } catch {
      onToast("Could not update the post.");
    }
  }

  if (!posts) return <ListSkeleton />;
  return (
    <>
      {posts.map((p) => (
        <div key={p.id} className="post" style={{ gridTemplateColumns: "40px 1fr" }}>
          <Avatar name={p.authorName} url={p.authorAvatar} size={40} />
          <div className="stack" style={{ gap: 6 }}>
            <div className="post-head">
              <Link to={`/post/${p.id}`} className="post-name">{p.authorName}</Link>
              <span className="post-time">· {timeAgo(tsMillis(p.createdAt))}</span>
              {p.hidden && <span className="chip chip-warn">Hidden</span>}
              {p.flagged && <span className="chip chip-warn">Flagged</span>}
            </div>
            <p className="small" style={{ overflowWrap: "anywhere" }}>{p.text.slice(0, 200)}</p>
            <div className="small muted num">${usdFromCents(p.raisedCents)} / ${usdFromCents(p.neededCents)} · {p.status}</div>
            <div className="row-wrap">
              <button className="btn btn-sm" onClick={() => moderate(p, { hidden: !p.hidden })}>{p.hidden ? "Unhide" : "Hide"}</button>
              <button className="btn btn-sm btn-ghost" onClick={() => moderate(p, { flagged: !p.flagged })}>{p.flagged ? "Unflag" : "Flag"}</button>
            </div>
          </div>
        </div>
      ))}
    </>
  );
}

function Users({ onToast }: { onToast: (m: string) => void }) {
  const { user } = useAuth();
  const [users, setUsers] = useState<U[] | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "givers" | "receivers" | "verified">("all");
  const [sort, setSort] = useState<SortKey>("newest");
  useEffect(
    () =>
      onSnapshot(query(collection(db, "users"), orderBy("createdAt", "desc"), limit(300)), async (s) => {
        const list = await Promise.all(
          s.docs.map(async (d) => {
            const priv = await getDoc(doc(db, "userPrivate", d.id)).catch(() => null);
            return { uid: d.id, ...(d.data() as Omit<U, "uid">), email: priv?.get("email") as string | undefined } as U;
          }),
        );
        setUsers(list);
      }, () => setUsers([])),
    [],
  );

  async function toggle(u: Profile) {
    try {
      await updateDoc(doc(db, "users", u.uid), { suspended: !u.suspended });
      onToast(u.suspended ? "Account restored" : "Account suspended");
    } catch (e) {
      onToast(toApiError(e).message);
    }
  }

  async function setVerified(u: Profile, verified: boolean) {
    try {
      await updateDoc(doc(db, "users", u.uid), { verified, verifiedAt: serverTimestamp(), verifiedBy: user!.uid });
      invalidateUserFlags(u.uid);
      onToast(verified ? `${u.fullName} is now verified` : "Verification removed");
    } catch (e) {
      onToast(toApiError(e).message);
    }
  }

  async function toggleAward(u: Profile, id: string) {
    const cur = u.awards ?? [];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    try {
      await updateDoc(doc(db, "users", u.uid), { awards: next, awardsUpdatedBy: user!.uid });
      const a = AWARDS.find((x) => x.id === id)!;
      onToast(cur.includes(id) ? `${a.name} removed` : `${a.name} given to ${u.fullName}`);
    } catch (e) {
      onToast(toApiError(e).message);
    }
  }

  if (!users) return <ListSkeleton />;
  const needle = q.trim().toLowerCase();
  const shown = users.filter((u) => {
    if (filter === "givers" && u.role !== "giver") return false;
    if (filter === "receivers" && u.role !== "receiver") return false;
    if (filter === "verified" && !u.verified) return false;
    if (!needle) return true;
    return [u.fullName, u.email ?? "", u.address, u.uid].some((f) => f.toLowerCase().includes(needle));
  }).sort(SORTS[sort].fn);
  return (
    <>
      <div className="page-pad stack" style={{ gap: 10 }}>
        <input className="input admin-search" type="search" placeholder="Search name, email, wallet or user ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search users" />
        <div className="segmented" role="tablist" aria-label="Filter users">
          {(["all", "givers", "receivers", "verified"] as const).map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}>{f[0].toUpperCase() + f.slice(1)}</button>
          ))}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <label className="small muted" htmlFor="user-sort">Sort by</label>
          <select id="user-sort" className="input" style={{ width: "auto" }} value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            {(Object.keys(SORTS) as SortKey[]).map((k) => <option key={k} value={k}>{SORTS[k].label}</option>)}
          </select>
          <span className="spacer" />
          <span className="small muted num">{shown.length} of {users.length}</span>
        </div>
        <p className="small muted">Tip: check the Top givers board, then give your best givers the Top Giver badge here. Verify only people whose identity you've confirmed.</p>
      </div>
      {shown.length === 0 && <p className="page-pad muted">No users match.</p>}
      {shown.map((u) => (
        <div key={u.uid} className="lb-row" style={{ gridTemplateColumns: "40px 1fr", alignItems: "start" }}>
          <Avatar name={u.fullName} url={u.avatarUrl} size={40} />
          <div style={{ minWidth: 0 }}>
            <Link to={`/u/${u.uid}`} className="name-line" style={{ fontWeight: 800, color: "inherit" }}>{u.fullName}{u.verified && <VerifiedTick size={16} />}</Link>
            <div className="small muted" style={{ overflowWrap: "anywhere" }}>{u.role} · {u.email ?? "no email"}{u.suspended ? " · suspended" : ""}</div>
            <div className="mono small muted" style={{ overflowWrap: "anywhere" }}>{u.address}</div>
            <div className="award-toggles" aria-label="Badges">
              {AWARDS.map((a) => (
                <button key={a.id} className="award-toggle" aria-pressed={(u.awards ?? []).includes(a.id)} onClick={() => toggleAward(u, a.id)} title={a.description}>
                  {a.emoji} {a.name}
                </button>
              ))}
            </div>
            <div className="row-wrap" style={{ marginTop: 10 }}>
              <button className={`btn btn-sm ${u.verified ? "btn-ghost" : "btn-primary"}`} onClick={() => setVerified(u, !u.verified)}>
                {u.verified ? "Remove tick" : <><VerifiedTick size={15} /> Verify</>}
              </button>
              <button className={`btn btn-sm ${u.suspended ? "" : "btn-danger"}`} onClick={() => toggle(u)}>{u.suspended ? "Restore" : "Suspend"}</button>
            </div>
          </div>
        </div>
      ))}
    </>
  );
}

type U = Profile & { email?: string; createdAt?: { toMillis: () => number } };
type SortKey = "newest" | "oldest" | "az" | "za" | "verified" | "givers" | "receivers" | "suspended";
const ms = (u: U) => u.createdAt?.toMillis?.() ?? 0;
const byName = (a: U, b: U) => a.fullName.localeCompare(b.fullName);
const SORTS: Record<SortKey, { label: string; fn: (a: U, b: U) => number }> = {
  newest: { label: "Newest first", fn: (a, b) => ms(b) - ms(a) },
  oldest: { label: "Oldest first", fn: (a, b) => ms(a) - ms(b) },
  az: { label: "Name A–Z", fn: byName },
  za: { label: "Name Z–A", fn: (a, b) => byName(b, a) },
  verified: { label: "Verified first", fn: (a, b) => Number(!!b.verified) - Number(!!a.verified) || byName(a, b) },
  givers: { label: "Givers first", fn: (a, b) => Number(b.role === "giver") - Number(a.role === "giver") || byName(a, b) },
  receivers: { label: "Receivers first", fn: (a, b) => Number(b.role === "receiver") - Number(a.role === "receiver") || byName(a, b) },
  suspended: { label: "Suspended first", fn: (a, b) => Number(!!b.suspended) - Number(!!a.suspended) || byName(a, b) },
};

function Notify({ onToast }: { onToast: (m: string) => void }) {
  const { user } = useAuth();
  const [users, setUsers] = useState<U[] | null>(null);
  const [to, setTo] = useState<"everyone" | "givers" | "receivers" | "one">("everyone");
  const [who, setWho] = useState("");
  const [pick, setPick] = useState<U | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => onSnapshot(query(collection(db, "users"), orderBy("createdAt", "desc"), limit(2000)), (s) => setUsers(s.docs.map((d) => ({ uid: d.id, ...d.data() }) as U)), () => setUsers([])), []);

  const needle = who.trim().toLowerCase();
  const matches = needle && users ? users.filter((u) => u.fullName.toLowerCase().includes(needle) || u.uid.toLowerCase().startsWith(needle)).slice(0, 6) : [];
  const recipients: U[] = !users ? [] : to === "one" ? (pick ? [pick] : []) : users.filter((u) => to === "everyone" || (to === "givers" ? u.role === "giver" : u.role === "receiver"));

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!recipients.length || !title.trim() || !body.trim()) return;
    if (recipients.length > 1 && !confirm(`Send this to ${recipients.length} people?`)) return;
    setBusy(true);
    try {
      for (let i = 0; i < recipients.length; i += 400) {
        const b = writeBatch(db);
        recipients.slice(i, i + 400).forEach((u) =>
          b.set(doc(collection(db, "users", u.uid, "notifications")), {
            type: "admin", title: title.trim(), body: body.trim(), link: null, read: false, createdAt: serverTimestamp(), fromAdmin: user!.uid,
          }),
        );
        await b.commit();
      }
      onToast(`Sent to ${recipients.length} ${recipients.length === 1 ? "person" : "people"}`);
      setTitle(""); setBody("");
    } catch (err) {
      onToast(toApiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  if (!users) return <ListSkeleton />;
  return (
    <form className="page-pad stack" onSubmit={send}>
      <div className="segmented" role="tablist" aria-label="Send to">
        {(["everyone", "givers", "receivers", "one"] as const).map((k) => (
          <button type="button" key={k} role="tab" aria-selected={to === k} onClick={() => setTo(k)}>{k === "one" ? "One person" : k[0].toUpperCase() + k.slice(1)}</button>
        ))}
      </div>
      {to === "one" && (
        <div className="stack" style={{ gap: 6 }}>
          {pick ? (
            <div className="row card" style={{ gap: 10 }}>
              <Avatar name={pick.fullName} url={pick.avatarUrl} size={32} />
              <strong className="name-line">{pick.fullName}{pick.verified && <VerifiedTick size={15} />}</strong>
              <span className="spacer" />
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPick(null)}>Change</button>
            </div>
          ) : (
            <>
              <input className="input" placeholder="Search a name or user ID" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Find a user" />
              {matches.map((u) => (
                <button type="button" key={u.uid} className="row card" style={{ gap: 10, textAlign: "left", cursor: "pointer" }} onClick={() => { setPick(u); setWho(""); }}>
                  <Avatar name={u.fullName} url={u.avatarUrl} size={32} />
                  <span className="name-line">{u.fullName}{u.verified && <VerifiedTick size={15} />}</span>
                  <span className="spacer" /><span className="small muted">{u.role}</span>
                </button>
              ))}
            </>
          )}
        </div>
      )}
      <input className="input" placeholder="Title (e.g. New feature!)" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Title" required />
      <textarea className="input" placeholder="Message" maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} aria-label="Message" required />
      <button className="btn btn-primary" disabled={busy || !recipients.length || !title.trim() || !body.trim()}>
        {busy ? "Sending…" : `Send to ${recipients.length} ${recipients.length === 1 ? "person" : "people"}`}
      </button>
      <p className="small muted">It appears in their Notifications tab with a 📣, and the bell shows a red dot.</p>
    </form>
  );
}
