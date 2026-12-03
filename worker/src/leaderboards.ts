/** Top Givers boards (week, month, all time), rebuilt from verified-gift aggregates only. */
import { LEADERBOARD, type LeaderboardPeriod } from "./shared/appConfig";
import { monthId, weekId } from "./shared/time";
import type { Db, Doc, Write } from "./firestore";

interface RawRow {
  uid: string;
  cents: number;
  wishes: number;
}

export async function rebuildLeaderboards(db: Db, now = new Date()): Promise<void> {
  const w = `w_${weekId(now)}`;
  const m = `m_${monthId(now)}`;
  const specs: Record<LeaderboardPeriod, { periodId: string; parent: string; collection: string; c: string; wi: string }> = {
    week: { periodId: w, parent: `periods/${w}`, collection: "givers", c: "cents", wi: "wishes" },
    month: { periodId: m, parent: `periods/${m}`, collection: "givers", c: "cents", wi: "wishes" },
    alltime: { periodId: "alltime", parent: "", collection: "giverStats", c: "totalGivenCents", wi: "wishesGranted" },
  };
  const results = {} as Record<LeaderboardPeriod, { periodId: string; byAmount: RawRow[]; byWishes: RawRow[] }>;
  const uids = new Set<string>();
  for (const key of LEADERBOARD.PERIODS) {
    const s = specs[key];
    const map = (r: { id: string; data: Doc }): RawRow => ({ uid: String(r.data.uid ?? r.id), cents: Number(r.data[s.c] ?? 0), wishes: Number(r.data[s.wi] ?? 0) });
    const [a, b] = await Promise.all([
      db.query({ parent: s.parent, collection: s.collection, orderBy: s.c, limit: LEADERBOARD.SIZE }),
      db.query({ parent: s.parent, collection: s.collection, orderBy: s.wi, limit: LEADERBOARD.SIZE }),
    ]);
    results[key] = { periodId: s.periodId, byAmount: a.map(map).filter((r) => r.cents > 0), byWishes: b.map(map).filter((r) => r.wishes > 0) };
    [...results[key].byAmount, ...results[key].byWishes].forEach((r) => uids.add(r.uid));
  }
  const profiles = await db.get([...uids].map((u) => `users/${u}`).concat("system/leaderboardMembers"));
  const positions = new Map<string, Doc>();
  const at = new Date();
  const writes: Write[] = [];
  for (const key of LEADERBOARD.PERIODS) {
    const r = results[key];
    const row = (x: RawRow, i: number, board: "byAmount" | "byWishes") => {
      const p = profiles.get(`users/${x.uid}`);
      const visible = p?.publicGiving === true;
      const pos = positions.get(x.uid) ?? {};
      pos[key] = { ...((pos[key] as Doc) ?? {}), periodId: r.periodId, [board]: i + 1 };
      positions.set(x.uid, pos);
      return {
        position: i + 1,
        anonymous: !visible,
        name: visible ? String(p?.fullName ?? LEADERBOARD.ANONYMOUS_NAME) : LEADERBOARD.ANONYMOUS_NAME,
        uid: visible ? x.uid : null,
        avatarUrl: visible ? ((p?.avatarUrl as string | null) ?? null) : null,
        rank: String(p?.rank ?? "seed"),
        cents: x.cents,
        wishes: x.wishes,
      };
    };
    writes.push({
      path: `leaderboards/${key}`,
      data: { period: key, periodId: r.periodId, byAmount: r.byAmount.map((x, i) => row(x, i, "byAmount")), byWishes: r.byWishes.map((x, i) => row(x, i, "byWishes")), updatedAt: at },
    });
  }
  const prev = ((profiles.get("system/leaderboardMembers")?.uids as string[]) ?? []).filter((u) => !positions.has(u));
  for (const u of prev) writes.push({ path: `giverStats/${u}`, merge: true, data: { positions: {} } });
  for (const [u, pos] of positions) writes.push({ path: `giverStats/${u}`, merge: true, data: { positions: pos } });
  writes.push({ path: "system/leaderboardMembers", data: { uids: [...positions.keys()], updatedAt: at } });
  await db.commit(writes);
}
