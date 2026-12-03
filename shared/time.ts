/** Calendar helpers in the community home timezone (Africa/Lagos, UTC+1, no DST). Shared by web and Worker. */
export const HOME_TZ_OFFSET_MIN = 60;

function shifted(d: Date): Date {
  return new Date(d.getTime() + HOME_TZ_OFFSET_MIN * 60_000);
}

/** YYYY-MM in the home timezone. */
export function monthId(d = new Date()): string {
  return shifted(d).toISOString().slice(0, 7);
}

/** YYYY-MM-DD in the home timezone. */
export function dayId(d = new Date()): string {
  return shifted(d).toISOString().slice(0, 10);
}

export function previousDayId(id: string): string {
  const t = Date.parse(`${id}T00:00:00Z`) - 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** ISO-8601 week id like 2026-W49 in the home timezone (weeks start Monday). */
export function weekId(d = new Date()): string {
  const s = shifted(d);
  const date = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Next streak value given the previous last-give day. */
export function nextStreak(lastDay: string | null, current: number, today: string): number {
  if (lastDay === today) return Math.max(current, 1);
  if (lastDay && previousDayId(today) === lastDay) return current + 1;
  return 1;
}

