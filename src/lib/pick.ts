/** 挑地點：全部地點攤在地圖上，選好再放進某一天 */
import type { LatLng, Place, Trip } from "@/types";
import { dayColor } from "./day-color";
import { placeRows } from "./place-rows";
import type { TripSchedule } from "./scheduler";

/** pick 全部地點、day 當天路線、all 全部日期的路線 */
export type MapMode = "pick" | "day" | "all";

export interface PickPin {
  id: string;
  name: string;
  icon: Place["category"];
  location: LatLng | null;
  /** 已排的是那天的顏色，還沒排的是灰色 */
  color: string;
  /** 當天第幾站，還沒排的是空字串 */
  number: string;
}

export function pickPins(trip: Trip, schedule: TripSchedule): PickPin[] {
  const places = new Map(trip.places.map((p) => [p.id, p]));
  return placeRows(schedule).flatMap((r) => {
    const p = r.kind === "place" ? places.get(r.id) : undefined;
    if (!p || r.kind !== "place") return [];
    const day = schedule.days.findIndex((d) => d.date === r.date);
    return [{ id: p.id, name: p.name, icon: p.category, location: p.location, color: day < 0 ? "var(--muted)" : dayColor(day), number: r.number ? String(r.number) : "" }];
  });
}
