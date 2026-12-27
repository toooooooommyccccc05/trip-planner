import type { Category, ClosureCheck, DateStr, OpeningHours, PlaceCheck } from "@/types";
import { weeklyHours } from "../hours";
import { SAMPLE_TRIP } from "../sample";
import { weekday } from "../time";

const byName = new Map(SAMPLE_TRIP.places.map((p) => [p.name, p]));

/** 沒有任何資料時的假設時段。來源標成 assumed，介面會一直顯示黃燈。 */
export function assumedHours(category: Category): OpeningHours {
  const range: [string, string] =
    category === "restaurant" ? ["11:00", "21:00"] : category === "shopping" ? ["10:00", "21:00"] : ["09:00", "17:00"];
  return { source: "assumed", weekly: weeklyHours([range]) };
}

export function mockPlace(name: string): PlaceCheck | null {
  const p = byName.get(name);
  return p ? { found: true, source: "mock", location: p.location, matchedName: p.name, hours: p.hours } : null;
}

/**
 * 示範店家才有模擬的公告結果，其他店家一律回報「沒有實際搜尋」，
 * 不會替真實店家編造營業或公休。
 */
export function mockClosure(name: string, date: DateStr): ClosureCheck {
  const checkedAt = new Date().toISOString();
  if (!byName.has(name)) {
    return {
      origin: "none", checkedAt, status: "unknown", confidence: "low", sources: [],
      summary: "請點下面的 Google Maps 或 IG 確認當天有沒有開，再勾選確認",
    };
  }
  const mock = { origin: "mock" as const, checkedAt, sources: [] };
  if (name === "示範吐司專門店" && weekday(date) === 2) {
    return { ...mock, status: "closed", confidence: "high", summary: "（模擬）IG 公告當天員工旅遊，臨時公休" };
  }
  if (name === "示範海鮮餐廳") {
    return { ...mock, status: "suspected_closure", confidence: "medium", summary: "（模擬）粉專提到三月上旬會休息幾天，沒寫確切日期" };
  }
  return { ...mock, status: "open", confidence: "medium", summary: "（模擬）沒有查到臨時公休公告" };
}
