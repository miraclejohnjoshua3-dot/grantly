import { collection, doc, limit, onSnapshot, orderBy, query, writeBatch } from "firebase/firestore";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { EmptyState } from "../components/Bits";
import { IconBell } from "../components/Icons";
import { TopBar } from "../components/Layout";
import { ListSkeleton } from "../components/Skeleton";
import { db } from "../firebase";
import { useAuth } from "../lib/auth";
import { timeAgo, tsMillis } from "../lib/format";
import type { NotificationDoc } from "../lib/types";

const ICONS: Record<string, string> = { gift: "🎁", funded: "✨", thanks: "💌", update: "📝", deposit: "⬇️", withdraw: "⬆️", rank: "🏅", badge: "🌟", admin: "📣" };

export default function Notifications() {
  const { user } = useAuth();
  const [items, setItems] = useState<NotificationDoc[] | null>(null);

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, "users", user.uid, "notifications"), orderBy("createdAt", "desc"), limit(50));
    return onSnapshot(q, (s) => setItems(s.docs.map((d) => ({ id: d.id, ...d.data() }) as NotificationDoc)), () => setItems([]));
  }, [user]);

  // Mark everything visible as read shortly after opening.
  useEffect(() => {
    if (!user || !items) return;
    const unread = items.filter((n) => !n.read);
    if (unread.length === 0) return;
    const t = setTimeout(() => {
      const b = writeBatch(db);
      unread.forEach((n) => b.update(doc(db, "users", user.uid, "notifications", n.id), { read: true }));
      b.commit().catch(() => undefined);
    }, 1200);
    return () => clearTimeout(t);
  }, [items, user]);

  return (
    <>
      <TopBar title="Notifications" />
      {items === null && <ListSkeleton />}
      {items?.length === 0 && (
        <EmptyState icon={<IconBell />} title="You're all caught up">
          Thank-yous, gifts and updates will show up here.
        </EmptyState>
      )}
      {items?.map((n) => (
        <Link key={n.id} to={n.link ?? "/home"} className={`notif ${n.read ? "" : "unread"}`}>
          <span className="notif-icon" aria-hidden="true">{ICONS[n.type] ?? "•"}</span>
          <div style={{ minWidth: 0 }}>
            <div className="row" style={{ gap: 6 }}>
              <strong>{n.title}</strong>
              <span className="spacer" />
              <span className="small muted">{timeAgo(tsMillis(n.createdAt))}</span>
            </div>
            <p className="small" style={{ color: "var(--text-2)", overflowWrap: "anywhere" }}>{n.body}</p>
          </div>
        </Link>
      ))}
    </>
  );
}
