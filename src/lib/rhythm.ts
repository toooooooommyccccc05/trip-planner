/** 整趟時間表：把每天切成停留、移動、空檔的色塊，所有日子共用同一條時間軸 */
import type { DaySchedule } from "./scheduler";

export interface Block {
  id: string;
  kind: "place" | "event" | "move";
  from: number;
  to: number;
  label: string;
  number?: number;
  conflict: boolean;
}

export function dayBlocks(day: DaySchedule): Block[] {
  const blocks: Block[] = [];
  let n = 0;
  const move = (id: string, arrive: number, minutes: number | undefined) => {
    if (minutes) blocks.push({ id: `${id}-move`, kind: "move", from: arrive - minutes, to: arrive, label: "移動", conflict: false });
  };
  for (const i of day.items) {
    move(i.id, i.arrive, i.leg?.minutes);
    const conflict = i.issues.some((x) => x.level === "red");
    if (i.type === "place") blocks.push({ id: i.id, kind: "place", from: i.start, to: i.end, label: i.place.name, number: ++n, conflict });
    else blocks.push({ id: i.id, kind: "event", from: i.start, to: i.end, label: i.event.label, conflict });
  }
  if (day.hotelArrival) move("hotel", day.hotelArrival.arrive, day.hotelArrival.leg.minutes);
  return blocks;
}

/** 共用時間軸，對齊整點；沒有行程時給 09:00–21:00 */
export function timeAxis(days: Block[][]): { from: number; to: number; ticks: number[] } {
  const all = days.flat();
  const from = Math.floor(Math.min(...all.map((b) => b.from), 540) / 60) * 60;
  const to = Math.ceil(Math.max(...all.map((b) => b.to), 1260) / 60) * 60;
  const step = to - from > 15 * 60 ? 240 : 180;
  const ticks: number[] = [];
  for (let t = Math.ceil(from / step) * step; t < to; t += step) ticks.push(t);
  return { from, to, ticks };
}
