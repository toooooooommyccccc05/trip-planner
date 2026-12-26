import type { ClosureCheck, Light, Trip } from "@/types";
import { closureKey, type DaySchedule, type PlaceItem, type TripSchedule } from "./scheduler";

export interface PlaceStatus {
  light: Light;
  /** 燈號原因，最重要的放第一個 */
  reasons: string[];
  closure: ClosureCheck | null;
  confirmed: boolean;
}

/**
 * 紅：撞到公休、打烊、班機或訂位，或查到明確的公休公告
 * 綠：時間對得上「而且」有查過公告沒問題，或已人工確認
 * 黃：其他。沒查過、查不到、資料是假設的，都不算營業中
 */
export function placeStatus(item: PlaceItem, date: string, trip: Trip): PlaceStatus {
  const key = closureKey(item.id, date);
  const closure = trip.closures[key] ?? null;
  const confirmed = trip.confirmed[key] === true;
  const red = item.issues.filter((i) => i.level === "red").map((i) => i.text);
  const yellow = item.issues.filter((i) => i.level === "yellow").map((i) => i.text);

  if (closure?.status === "closed" && !confirmed) red.push(`查到公休：${closure.summary}`);
  if (red.length) return { light: "red", reasons: [...red, ...yellow], closure, confirmed };

  if (!confirmed) {
    if (!closure) yellow.push("還沒查臨時公休");
    else if (closure.status === "suspected_closure") yellow.unshift(`疑似臨時公休：${closure.summary}`);
    else if (closure.status === "unknown") yellow.push(closure.summary || "查不到公告，請人工確認");
  }
  // 錯過用餐時段、時段未知但已確認，屬於提醒，不影響「有沒有開」
  const blocking = item.issues.some(
    (i) => i.code === "hours_assumed" || (i.code === "hours_unknown" && !confirmed),
  );
  const verified = confirmed || closure?.status === "open";
  if (verified && (!blocking || confirmed)) {
    return { light: "green", reasons: yellow.length ? yellow : [confirmed ? "已人工確認營業" : "時間吻合，沒有查到公休公告"], closure, confirmed };
  }
  return { light: "yellow", reasons: yellow, closure, confirmed };
}

export function dayLight(day: DaySchedule, trip: Trip): Light {
  let light: Light = "green";
  if (day.hotelArrival?.issues.some((i) => i.level === "red")) return "red";
  for (const item of day.items) {
    const l =
      item.type === "place"
        ? placeStatus(item, day.date, trip).light
        : item.issues.some((i) => i.level === "red")
          ? "red"
          : "green";
    if (l === "red") return "red";
    if (l === "yellow") light = "yellow";
  }
  return light;
}

export interface Summary {
  travelMin: number;
  conflicts: number;
  verified: number;
  total: number;
  unscheduled: number;
}

export function summarize(schedule: TripSchedule, trip: Trip): Summary {
  let conflicts = 0;
  let verified = 0;
  let total = 0;
  for (const day of schedule.days) {
    if (day.hotelArrival?.issues.some((i) => i.level === "red")) conflicts++;
    for (const item of day.items) {
      if (item.type === "event") {
        if (item.issues.some((i) => i.level === "red")) conflicts++;
        continue;
      }
      total++;
      const { light } = placeStatus(item, day.date, trip);
      if (light === "red") conflicts++;
      if (light === "green") verified++;
    }
  }
  return {
    travelMin: schedule.days.reduce((s, d) => s + d.travelMin, 0),
    conflicts,
    verified,
    total: total + schedule.unscheduled.length,
    unscheduled: schedule.unscheduled.length,
  };
}
