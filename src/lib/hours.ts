import type { DateStr, Interval, OpeningHours } from "@/types";
import { addDays, fmt, weekday, weekdayName } from "./time";

/** 某一天「自己的」營業時段，不含前一天跨夜過來的部分 */
export function ownIntervals(hours: OpeningHours, date: DateStr): Interval[] {
  return hours.overrides?.[date] ?? hours.weekly[weekday(date)] ?? [];
}

/**
 * 某一天實際可以進店的時段，以當天 00:00 為 0。
 * 會併入前一天跨午夜的尾段（週二 18:00–02:00 → 週三 00:00–02:00），
 * 以及隔天的時段（給跨午夜的行程用），相連的時段會合併（24 小時營業）。
 */
export function intervalsFor(hours: OpeningHours, date: DateStr): Interval[] {
  const all: Interval[] = [];
  for (const offset of [-1, 0, 1]) {
    for (const i of ownIntervals(hours, addDays(date, offset))) {
      all.push({ open: i.open + offset * 1440, close: i.close + offset * 1440 });
    }
  }
  all.sort((a, b) => a.open - b.open);
  const merged: Interval[] = [];
  for (const i of all) {
    const last = merged[merged.length - 1];
    if (last && i.open <= last.close) last.close = Math.max(last.close, i.close);
    else merged.push({ ...i });
  }
  return merged.filter((i) => i.close > 0);
}

export type Visit =
  | { kind: "ok"; start: number; wait: number; close: number }
  | { kind: "closed_today" }
  | { kind: "already_closed"; closedAt: number }
  | { kind: "too_short"; start: number; wait: number; close: number };

/**
 * 在 arrive 抵達、想停留 stay 分鐘，排不排得進營業時間。
 * lastOrder 是打烊前幾分鐘停止點餐：必須在那之前開始。
 */
export function fitVisit(
  hours: OpeningHours,
  date: DateStr,
  arrive: number,
  stay: number,
  lastOrder = 0,
): Visit {
  const intervals = intervalsFor(hours, date)
    // 隔天才開的時段只有本來就排到半夜時才算數，否則會變成「等 20 小時開門」
    .filter((i) => i.open < 1440 || arrive >= 1440);
  const today = intervals.filter((i) => i.close > 0 && i.open < 1440);
  const openedToday = ownIntervals(hours, date).length > 0;

  let short: Visit | null = null;
  for (const i of intervals) {
    const start = Math.max(arrive, i.open);
    if (start >= i.close - lastOrder) continue;
    const visit = { start, wait: start - arrive, close: i.close };
    if (start + stay <= i.close) return { kind: "ok", ...visit };
    short ??= { kind: "too_short", ...visit };
  }
  if (short) return short;
  if (!openedToday) return { kind: "closed_today" };
  return { kind: "already_closed", closedAt: Math.max(...today.map((i) => i.close - lastOrder)) };
}

export function describeDay(hours: OpeningHours | null, date: DateStr): string {
  if (!hours) return "營業時間未知";
  const own = ownIntervals(hours, date);
  if (!own.length) return "公休";
  if (own.length === 1 && own[0].open === 0 && own[0].close >= 1440) return "24 小時";
  return own.map((i) => `${fmt(i.open)}–${fmt(i.close)}`).join("、");
}

export function closedWeekdays(hours: OpeningHours): string {
  const days = hours.weekly.flatMap((d, i) => (d.length ? [] : [weekdayName(i)]));
  return days.length ? `${days.join("、")}公休` : "每天營業";
}

/** 每天相同時段的捷徑，closed 是公休的星期 */
export function weeklyHours(ranges: [string, string][], closed: number[] = []): Interval[][] {
  const day = ranges.map(([a, b]) => parseRange(a, b));
  return Array.from({ length: 7 }, (_, i) => (closed.includes(i) ? [] : day.map((r) => ({ ...r }))));
}

export function parseRange(open: string, close: string): Interval {
  const [oh, om] = open.split(":").map(Number);
  const [ch, cm] = close.split(":").map(Number);
  const o = oh * 60 + om;
  let c = ch * 60 + cm;
  if (c <= o) c += 1440;
  return { open: o, close: c };
}

/** 「11:30-14:00, 17:00-20:30」→ 時段；空白或「休」= 公休；看不懂回傳 null */
export function parseHoursText(text: string): Interval[] | null {
  const t = text.trim();
  if (!t || /休|closed/i.test(t)) return [];
  if (/24\s*(小時|h)/i.test(t)) return [{ open: 0, close: 1440 }];
  const out: Interval[] = [];
  for (const part of t.split(/[,、，;；]/)) {
    const m = part.trim().match(/^(\d{1,2}):(\d{2})\s*[-–~～—]\s*(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const [oh, om, ch, cm] = m.slice(1).map(Number);
    if (oh > 23 || ch > 30 || om > 59 || cm > 59) return null;
    const open = oh * 60 + om;
    const close = ch * 60 + cm;
    out.push({ open, close: close <= open ? close + 1440 : close });
  }
  return out.sort((a, b) => a.open - b.open);
}

export function hoursToText(intervals: Interval[]): string {
  if (intervals.length === 1 && intervals[0].open === 0 && intervals[0].close === 1440) return "24小時";
  const f = (m: number) => fmt(m % 1440);
  return intervals.map((i) => `${f(i.open)}-${f(i.close)}`).join(", ");
}
