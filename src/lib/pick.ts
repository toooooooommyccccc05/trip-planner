/** 挑地點：全部地點攤在地圖上，選好再放進某一天 */
import type { LatLng, Trip } from "@/types";
import { dayColor } from "./day-color";
import { mergeStops, type StopIcon } from "./day-map";
import { placeRows } from "./place-rows";
import type { TripSchedule } from "./scheduler";

/** pick 全部地點、day 當天路線、all 全部日期的路線 */
export type MapMode = "pick" | "day" | "all";

export interface PickPin {
  id: string;
  name: string;
  icon: StopIcon;
  location: LatLng | null;
  /** 已排的是那天的顏色，還沒排的是灰色 */
  color: string;
  /** 當天第幾站，還沒排的是空字串 */
  number: string;
  /** 飯店、租車、機場：只標位置，不能勾選 */
  fixed: boolean;
}

export function pickPins(trip: Trip, schedule: TripSchedule): PickPin[] {
  const places = new Map(trip.places.map((p) => [p.id, p]));
  const anchors = trip.anchors.flatMap((a) =>
    a.location
      ? [{
          id: a.id, time: "", location: a.location, name: a.label || (a.kind === "hotel" ? "住宿" : a.kind === "car" ? "租車" : "機場"),
          icon: (a.kind === "hotel" ? "hotel" : a.kind === "car" ? `car-${a.action}` : `flight-${a.direction}`) as StopIcon,
        }]
      : [],
  );
  // 取車和還車常是同一間，合併成一個圖示
  const fixed = mergeStops(anchors).nodes.map((n) => ({ id: n.key, name: n.name, icon: n.icon, location: n.location, color: "var(--ink)", number: "", fixed: true }));
  const pins = placeRows(schedule).flatMap((r) => {
    const p = r.kind === "place" ? places.get(r.id) : undefined;
    if (!p || r.kind !== "place") return [];
    const day = schedule.days.findIndex((d) => d.date === r.date);
    return [{ id: p.id, name: p.name, icon: p.category, location: p.location, color: day < 0 ? "var(--muted)" : dayColor(day), number: r.number ? String(r.number) : "", fixed: false }];
  });
  return [...fixed, ...pins];
}
