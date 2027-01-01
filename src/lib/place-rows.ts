/** 「地點」頁的清單：日期標題、地點和固定行程排成一條，拖過標題就等於換天 */
import type { DateStr, HotelAnchor } from "@/types";
import type { EventItem, TripSchedule } from "./scheduler";
import { fmt } from "./time";

export type PlaceRow =
  | { kind: "day"; id: string; date: DateStr | null; count: number }
  | { kind: "place"; id: string; date: DateStr | null; number?: number }
  /** 機票、租車：時間固定，不能拖，但可以拖到它的前後 */
  | { kind: "event"; id: string; date: DateStr; item: EventItem }
  | { kind: "hotel"; id: string; date: DateStr; hotel: HotelAnchor; leaving: boolean; time: string };

export function placeRows({ days, unscheduled }: TripSchedule): PlaceRow[] {
  const rows: PlaceRow[] = [];
  for (const d of days) {
    const { date } = d;
    const { startHotel, endHotel } = d.context;
    let number = 0;
    rows.push({ kind: "day", id: `day|${date}`, date, count: d.items.filter((i) => i.type === "place").length });
    if (startHotel) rows.push({ kind: "hotel", id: `hotel-start|${date}`, date, hotel: startHotel, leaving: true, time: d.leaveHotelAt === null ? "" : fmt(d.leaveHotelAt) });
    for (const i of d.items) {
      if (i.type === "place") rows.push({ kind: "place", id: i.id, date, number: ++number });
      else rows.push({ kind: "event", id: i.id, date, item: i });
    }
    if (endHotel) rows.push({ kind: "hotel", id: `hotel-end|${date}`, date, hotel: endHotel, leaving: false, time: d.hotelArrival ? fmt(d.hotelArrival.arrive) : "" });
  }
  rows.push({ kind: "day", id: "day|none", date: null, count: unscheduled.length });
  for (const { place } of unscheduled) rows.push({ kind: "place", id: place.id, date: null });
  return rows;
}

/** 放開後落在哪天、接在哪一站（或固定行程）後面；沒有變動時回傳 null */
export function dropTarget(rows: PlaceRow[], id: string, overId: string): { date: DateStr | null; after?: string; before?: string } | null {
  const from = rows.findIndex((r) => r.id === id);
  const over = rows.findIndex((r) => r.id === overId);
  if (from < 0 || over < 0 || from === over) return null;
  const to = Math.max(1, over); // 拖到第一個日期上面，也算第一天的開頭
  const next = rows.filter((r) => r.id !== id);
  next.splice(to, 0, rows[from]);
  const { date } = next[to - 1];
  if (date === null && rows[from].date === null) return null; // 待安排沒有先後
  // 往上、往下找同一天最近的一站；飯店不在順序裡，略過
  const nearest = (step: 1 | -1) => {
    for (let i = to + step; next[i] && next[i].kind !== "day"; i += step) {
      if (next[i].kind !== "hotel") return next[i].id;
    }
  };
  return { date, after: nearest(-1), before: nearest(1) };
}
