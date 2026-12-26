import { describe, expect, it } from "vitest";
import { parseLatLng, parseMapsName } from "./geo";
import { fitVisit, hoursToText, intervalsFor, parseHoursText, weeklyHours } from "./hours";
import { parseClosure } from "./providers/closure";
import { parseGoogleHours } from "./providers/places";
import { zonedToUtc } from "./time";
import type { OpeningHours } from "@/types";

const h = (weekly: OpeningHours["weekly"]): OpeningHours => ({ source: "manual", weekly });
const SAT = "2027-03-06";
const SUN = "2027-03-07";

describe("跨午夜營業", () => {
  const bar = h(weeklyHours([["18:00", "02:00"]], [0])); // 週日公休
  it("23:30 進店待到隔天 01:00", () => {
    expect(fitVisit(bar, SAT, 1410, 90)).toMatchObject({ kind: "ok", wait: 0, close: 1560 });
  });
  it("公休日的凌晨還算前一晚的營業，中午就是公休", () => {
    expect(fitVisit(bar, SUN, 30, 60)).toMatchObject({ kind: "ok", start: 30 });
    expect(fitVisit(bar, SUN, 720, 60)).toEqual({ kind: "closed_today" });
  });
  it("24 小時營業會跨日相連", () => {
    expect(intervalsFor(h(weeklyHours([["00:00", "00:00"]])), SAT)).toEqual([{ open: -1440, close: 2880 }]);
  });
  it("午休空檔會等到晚餐開門", () => {
    const x = h(weeklyHours([["11:30", "14:00"], ["17:00", "20:30"]]));
    expect(fitVisit(x, SAT, 840, 60)).toMatchObject({ kind: "ok", start: 1020, wait: 180 });
  });
});

describe("Google 營業時間", () => {
  const t = (day: number, hour: number, minute = 0) => ({ day, hour, minute });
  it("沒有 close 是 24 小時；沒有資料是未知；空陣列是都不營業", () => {
    expect(parseGoogleHours({ periods: [{ open: t(0, 0) }] }, undefined, SAT)!.weekly[3]).toEqual([{ open: 0, close: 1440 }]);
    expect(parseGoogleHours(undefined, undefined, SAT)).toBeNull();
    expect(parseGoogleHours({ periods: [] }, undefined, SAT)!.weekly.every((d) => d.length === 0)).toBe(true);
  });
  it("週六晚上到週日凌晨", () => {
    const g = parseGoogleHours({ periods: [{ open: t(6, 18), close: t(0, 2) }] }, undefined, SAT)!;
    expect(g.weekly[6]).toEqual([{ open: 1080, close: 1560 }]);
    expect(g.weekly[0]).toEqual([]);
  });
  it("連續多天營業會切開", () => {
    const g = parseGoogleHours({ periods: [{ open: t(1, 8), close: t(3, 20) }] }, undefined, SAT)!;
    expect(g.weekly.slice(1, 4)).toEqual([[{ open: 480, close: 1440 }], [{ open: 0, close: 1440 }], [{ open: 0, close: 1200 }]]);
  });
  it("特別公休日蓋過一般時段", () => {
    const date = { year: 2027, month: 3, day: 7 };
    const g = parseGoogleHours({ periods: [{ open: t(0, 9), close: t(0, 18) }] }, { periods: [], specialDays: [{ date }] }, SAT)!;
    expect(g.overrides).toEqual({ [SUN]: [] });
    expect(fitVisit(g, SUN, 600, 30).kind).toBe("closed_today");
  });
});

describe("Gemini 回覆", () => {
  const reply = (text: string, grounded = true) =>
    parseClosure({ candidates: [{ content: { parts: [{ text }] }, groundingMetadata: grounded ? { groundingChunks: [{ web: { uri: "https://example.com/a", title: "官網" } }] } : undefined }] });
  const json = (status: string, confidence = "high") => JSON.stringify({ status, summary: "說明 {括號}", confidence });
  it("讀得懂包在程式碼區塊裡的 JSON，來源用 Google 給的", () => {
    expect(reply("```json\n" + json("closed") + "\n```")).toMatchObject({ status: "closed", sources: [{ title: "官網", url: "https://example.com/a" }] });
  });
  it("沒有來源就降級", () => {
    expect(reply(json("open"), false).status).toBe("unknown");
    expect(reply(json("closed"), false).status).toBe("suspected_closure");
  });
  it("壞掉的輸出變成 unknown，不會當機", () => {
    for (const s of ["", "抱歉", "{壞掉", '{"status":"maybe"}']) expect(reply(s).status).toBe("unknown");
    expect(parseClosure({}).status).toBe("unknown");
  });
});

describe("解析", () => {
  it("Google Maps 網址取地點座標，不取畫面中心", () => {
    const url = "https://www.google.com/maps/place/%E4%B8%87%E5%BA%A7%E6%AF%9B/@26.5,127.8,15z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d26.505!4d127.8503";
    expect(parseLatLng(url)).toEqual({ lat: 26.505, lng: 127.8503 });
    expect(parseMapsName(url)).toBe("万座毛");
    expect(parseLatLng("26.44, 127.71")).toEqual({ lat: 26.44, lng: 127.71 });
    expect(parseLatLng("https://maps.app.goo.gl/abc")).toBeNull();
  });
  it("手填時段來回轉換", () => {
    expect(parseHoursText("11:30-14:00, 17:00–02:00")).toEqual([{ open: 690, close: 840 }, { open: 1020, close: 1560 }]);
    expect(hoursToText([{ open: 1020, close: 1560 }])).toBe("17:00-02:00");
    expect(parseHoursText("公休")).toEqual([]);
    expect(parseHoursText("早上")).toBeNull();
  });
  it("當地時間換 UTC，含日光節約時間", () => {
    expect(zonedToUtc("2027-01-16", "09:00", "Asia/Tokyo").toISOString()).toBe("2027-01-16T00:00:00.000Z");
    expect(zonedToUtc("2027-07-01", "09:00", "Europe/Berlin").toISOString()).toBe("2027-07-01T07:00:00.000Z");
  });
});
