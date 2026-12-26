import type { DateStr, Minutes, TimeStr } from "@/types";

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

export function toMin(time: TimeStr): Minutes {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/** 1500 → 「隔天 01:00」 */
export function fmt(min: Minutes): string {
  const m = Math.round(min);
  const inDay = ((m % 1440) + 1440) % 1440;
  const text = `${String(Math.floor(inDay / 60)).padStart(2, "0")}:${String(inDay % 60).padStart(2, "0")}`;
  return m >= 1440 ? `隔天 ${text}` : m < 0 ? `前一天 ${text}` : text;
}

export function fmtDuration(min: number): string {
  const m = Math.round(min);
  if (m < 60) return `${m} 分`;
  const rest = m % 60;
  return rest ? `${Math.floor(m / 60)} 小時 ${rest} 分` : `${Math.floor(m / 60)} 小時`;
}

/** 日期一律用 UTC 正午運算，避免瀏覽器所在時區與日光節約時間造成偏差 */
function parse(date: DateStr): Date {
  return new Date(`${date}T12:00:00Z`);
}

export function addDays(date: DateStr, n: number): DateStr {
  const d = parse(date);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function weekday(date: DateStr): number {
  return parse(date).getUTCDay();
}

export function diffDays(from: DateStr, to: DateStr): number {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000);
}

export function dateRange(start: DateStr, end: DateStr): DateStr[] {
  const n = diffDays(start, end);
  if (!Number.isFinite(n) || n < 0) return [];
  return Array.from({ length: Math.min(n, 59) + 1 }, (_, i) => addDays(start, i));
}

export function weekdayName(day: number): string {
  return `週${WEEKDAYS[day]}`;
}

export function fmtDate(date: DateStr): string {
  const [, m, d] = date.split("-").map(Number);
  return `${m}/${d}（${WEEKDAYS[weekday(date)]}）`;
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz.length > 0;
  } catch {
    return false;
  }
}

/** 目的地現在的日期 */
export function todayIn(tz: string, now: Date = new Date()): DateStr {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** 某時區與 UTC 的差距（毫秒） */
function offsetMs(at: Date, tz: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(at)
      .map((p) => [p.type, Number(p.value)]),
  );
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** 目的地當地時間 → UTC 時間點（給 Routes API 的 departureTime） */
export function zonedToUtc(date: DateStr, time: TimeStr, tz: string): Date {
  const wall = Date.parse(`${date}T${time}:00Z`);
  const guess = new Date(wall - offsetMs(new Date(wall), tz));
  return new Date(wall - offsetMs(guess, tz));
}
