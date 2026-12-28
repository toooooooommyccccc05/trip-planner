/** 「地點」頁的清單：日期標題和地點排成一條，拖過標題就等於換天 */
import type { DateStr } from "@/types";
import type { TripSchedule } from "./scheduler";

export type PlaceRow =
  | { kind: "day"; id: string; date: DateStr | null; count: number }
  | { kind: "place"; id: string; date: DateStr | null; number?: number };

export function placeRows({ days, unscheduled }: TripSchedule): PlaceRow[] {
  const rows: PlaceRow[] = [];
  for (const d of days) {
    const ids = d.items.filter((i) => i.type === "place").map((i) => i.id);
    rows.push({ kind: "day", id: `day|${d.date}`, date: d.date, count: ids.length });
    ids.forEach((id, i) => rows.push({ kind: "place", id, date: d.date, number: i + 1 }));
  }
  rows.push({ kind: "day", id: "day|none", date: null, count: unscheduled.length });
  for (const { place } of unscheduled) rows.push({ kind: "place", id: place.id, date: null });
  return rows;
}

/** 放開後落在哪天、接在哪一站後面；沒有變動時回傳 null */
export function dropTarget(rows: PlaceRow[], id: string, overId: string): { date: DateStr | null; after?: string; before?: string } | null {
  const from = rows.findIndex((r) => r.id === id);
  const to = rows.findIndex((r) => r.id === overId);
  if (from < 0 || to < 0 || from === to) return null;
  const next = rows.filter((r) => r.id !== id);
  next.splice(to, 0, rows[from]);
  // 拖到第一個日期上面，也算第一天的開頭
  const above = next[to - 1] ?? next[to + 1];
  const below = to === 0 ? next[2] : next[to + 1];
  if (above.date === null && rows[from].date === null) return null; // 待安排沒有先後
  return {
    date: above.date,
    after: above.kind === "place" ? above.id : undefined,
    before: below?.kind === "place" ? below.id : undefined,
  };
}
