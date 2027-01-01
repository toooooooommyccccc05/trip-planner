import { describe, expect, it } from "vitest";
import type { Place, Trip } from "@/types";
import { makeLookup } from "./geo";
import { weeklyHours } from "./hours";
import { mockClosure } from "./providers/mock";
import { SAMPLE_TRIP } from "./sample";
import { arrangeDay, autoSchedule, buildSchedule, closureKey, type TripSchedule } from "./scheduler";
import { placeStatus, summarize } from "./status";

const travel = makeLookup({}, "drive", 0);
const at = (lng: number) => ({ lat: 26, lng });

function place(id: string, over: Partial<Place> = {}): Place {
  return {
    id, name: id, city: "", category: "attraction", stayMin: 60, slot: "any", url: "", note: "",
    location: at(127), hours: { source: "manual", weekly: weeklyHours([["09:00", "18:00"]]) }, ...over,
  };
}
// 2027-03-06 是週六
function trip(places: Place[], over: Partial<Trip> = {}): Trip {
  return { ...SAMPLE_TRIP, startDate: "2027-03-06", endDate: "2027-03-06", anchors: [], places, plan: {}, ...over };
}
const reds = (s: TripSchedule) =>
  s.days.flatMap((d) => [...d.items.flatMap((i) => i.issues), ...(d.hotelArrival?.issues ?? [])]).filter((i) => i.level === "red");
const item = (s: TripSchedule, id: string) => s.days.flatMap((d) => d.items).find((i) => i.id === id)!;
const solve = (t: Trip) => {
  const solved = { ...t, plan: autoSchedule(t, travel) };
  return { trip: solved, schedule: buildSchedule(solved, travel) };
};
const D = "2027-03-06";

describe("simulateDay", () => {
  it("早到會等開門，並回報等待分鐘", () => {
    const a = place("a", { stayMin: 30 });
    const b = place("b", { hours: { source: "manual", weekly: weeklyHours([["11:00", "15:00"]]) } });
    const s = buildSchedule(trip([a, b], { plan: { [D]: ["a", "b"] } }), travel);
    expect(item(s, "b")).toMatchObject({ arrive: 570, start: 660, wait: 90, waitReason: "open", end: 720 });
  });

  it("打烊後抵達、待不完、整天公休都標紅", () => {
    const long = place("long", { stayMin: 400 });
    const cases: [Partial<Place>, string][] = [
      [{ hours: { source: "manual", weekly: weeklyHours([["10:00", "14:00"]]) } }, "already_closed"],
      [{ hours: { source: "manual", weekly: weeklyHours([["10:00", "16:00"]]) } }, "too_short"],
      [{ hours: { source: "manual", weekly: weeklyHours([["10:00", "20:00"]], [6]) } }, "closed_day"],
    ];
    for (const [over, code] of cases) {
      const s = buildSchedule(trip([long, place("x", over)], { plan: { [D]: ["long", "x"] } }), travel);
      expect(item(s, "x").issues.map((i) => i.code)).toContain(code);
    }
  });

  it("最後點餐時間之後抵達算衝突", () => {
    const x = place("x", { stayMin: 30, lastOrderMin: 60, hours: { source: "manual", weekly: weeklyHours([["10:00", "16:00"]]) } });
    const s = buildSchedule(trip([place("a", { stayMin: 375 }), x], { plan: { [D]: ["a", "x"] } }), travel);
    expect(item(s, "x").issues[0].code).toBe("already_closed");
  });

  it("趕不上固定行程會標出晚到多久，固定行程的時間不會被移動", () => {
    const pickup = SAMPLE_TRIP.anchors.find((a) => a.id === "a-pickup")!;
    const t = trip([place("a", { stayMin: 120, location: null })], {
      anchors: [{ ...pickup, date: D, time: "10:00", location: null } as typeof pickup],
      plan: { [D]: ["a", "a-pickup"] },
    });
    const ev = item(buildSchedule(t, travel), "a-pickup");
    expect(ev.issues[0]).toMatchObject({ level: "red", code: "late_for_event" });
    expect(ev.type === "event" && ev.event.start).toBe(600);
  });

  it("訂位時間：早到等待，晚到標紅", () => {
    const r = place("r", { fixedDate: D, reservedTime: "12:00" });
    const early = buildSchedule(trip([place("a"), r], { plan: { [D]: ["a", "r"] } }), travel);
    expect(item(early, "r")).toMatchObject({ start: 720, waitReason: "booking" });
    const late = buildSchedule(trip([place("a", { stayMin: 240 }), r], { plan: { [D]: ["a", "r"] } }), travel);
    expect(item(late, "r").issues[0].code).toBe("late_for_booking");
  });

  it("排在班機抵達之前或起飛之後都不行", () => {
    const flights = SAMPLE_TRIP.anchors.filter((a) => a.kind === "flight").map((a) => ({ ...a, date: D }));
    const [arrive, depart] = [{ ...flights[0], time: "10:00" }, { ...flights[1], time: "20:00" }];
    const t = trip([place("a"), place("b"), place("c")], { anchors: [arrive, depart], plan: { [D]: ["a", "a-arrive", "b", "a-depart", "c"] } });
    const s = buildSchedule(t, travel);
    expect(["a", "b", "c"].map((id) => item(s, id).issues.some((i) => i.code === "not_grounded"))).toEqual([true, false, true]);
  });

  it("凌晨起飛的班機，報到算在前一天深夜", () => {
    const depart = { ...SAMPLE_TRIP.anchors.find((a) => a.id === "a-depart")!, date: "2027-03-07", time: "01:00", bufferMin: 120 };
    const s = buildSchedule(trip([], { endDate: "2027-03-07", anchors: [depart as Trip["anchors"][number]] }), travel);
    expect(s.days.map((d) => d.items.length)).toEqual([1, 0]);
    expect(s.days[0].items[0]).toMatchObject({ start: 23 * 60 });
  });
});

describe("autoSchedule", () => {
  it("依地理位置順路排", () => {
    const { trip: t } = solve(trip([place("far", { location: at(127.3) }), place("near", { location: at(127.05) }), place("mid", { location: at(127.15) })],
      { anchors: [{ ...SAMPLE_TRIP.anchors.find((a) => a.id === "a-hotel1")!, checkInDate: "2027-03-05", checkOutDate: D, checkOutTime: "11:00", location: at(127) } as Trip["anchors"][number]] }));
    expect(t.plan[D]).toEqual(["near", "mid", "far"]);
  });

  it("公休日不排，改排有開的那天", () => {
    const x = place("x", { hours: { source: "manual", weekly: weeklyHours([["09:00", "18:00"]], [6]) } });
    const { trip: t } = solve(trip([x], { endDate: "2027-03-07" }));
    expect(t.plan).toEqual({ [D]: [], "2027-03-07": ["x"] });
  });

  it("全程公休就放到待安排，並說明原因", () => {
    const x = place("x", { hours: { source: "manual", weekly: weeklyHours([["09:00", "18:00"]], [6]) } });
    const { schedule } = solve(trip([x]));
    expect(schedule.unscheduled[0]).toMatchObject({ reason: "可以排的日子都公休", suggestions: [{ date: D, open: false, fits: false }] });
  });

  it("塞不下的不會硬排出衝突", () => {
    const { schedule } = solve(trip(Array.from({ length: 12 }, (_, i) => place(`p${i}`, { stayMin: 120 }))));
    expect(reds(schedule)).toEqual([]);
    expect(schedule.unscheduled.length).toBeGreaterThan(0);
  });

  it("示範行程全部排進去、沒有衝突，固定行程順序不變", () => {
    const { trip: t, schedule } = solve(SAMPLE_TRIP);
    expect(reds(schedule)).toEqual([]);
    expect(schedule.unscheduled).toEqual([]);
    for (const d of schedule.days) {
      const ev = d.items.filter((i) => i.type === "event").map((i) => i.id);
      expect(ev).toEqual(d.context.events.map((e) => e.id));
    }
    expect(Object.values(t.plan).flat()).toHaveLength(SAMPLE_TRIP.places.length + 4);
  });

  it("查到臨時公休後重排會換一天；人工確認可以推翻", () => {
    const key = closureKey("p-toast", "2027-03-09");
    const closures = { [key]: mockClosure("示範吐司專門店", "2027-03-09") };
    const only = { ...SAMPLE_TRIP, places: SAMPLE_TRIP.places.filter((p) => p.id === "p-toast"), closures };
    expect(closures[key].status).toBe("closed");
    expect(solve(only).trip.plan["2027-03-09"]).not.toContain("p-toast");
    const forced = { ...only, places: only.places.map((p) => ({ ...p, fixedDate: "2027-03-09" })) };
    expect(solve(forced).schedule.unscheduled[0].reason).toContain("公休公告");
    expect(solve({ ...forced, confirmed: { [key]: true } }).schedule.unscheduled).toEqual([]);
  });

  it("大量地點也能在合理時間內算完", () => {
    const many = Array.from({ length: 40 }, (_, i) => place(`p${i}`, { location: { lat: 26 + (i % 7) * 0.05, lng: 127 + (i % 11) * 0.05 } }));
    const t0 = performance.now();
    const { schedule } = solve(trip(many, { endDate: "2027-03-12" }));
    console.log("40 places / 7 days ms", Math.round(performance.now() - t0), "unscheduled", schedule.unscheduled.length);
    expect(reds(schedule)).toEqual([]);
  }, 30_000);
});

describe("燈號", () => {
  const light = (p: Place, over: Partial<Trip> = {}) => {
    const t = trip([p], { plan: { [D]: [p.id] }, ...over });
    const i = item(buildSchedule(t, travel), p.id);
    return i.type === "place" ? placeStatus(i, D, t).light : null;
  };
  const key = closureKey("a", D);
  const check = (status: "open" | "closed" | "unknown" | "suspected_closure") =>
    ({ closures: { [key]: { status, summary: "", confidence: "high" as const, sources: [], origin: "gemini" as const, checkedAt: "" } } });

  it("沒查過是黃燈，查過沒問題才是綠燈", () => {
    expect(light(place("a"))).toBe("yellow");
    expect(light(place("a"), check("open"))).toBe("green");
    expect(light(place("a"), check("unknown"))).toBe("yellow");
    expect(light(place("a"), check("suspected_closure"))).toBe("yellow");
    expect(light(place("a"), check("closed"))).toBe("red");
  });
  it("營業時間是假設值時，AI 說有開也不亮綠燈", () => {
    const p = place("a", { hours: { source: "assumed", weekly: weeklyHours([["09:00", "18:00"]]) } });
    expect(light(p, check("open"))).toBe("yellow");
  });
  it("人工確認可以蓋過公休公告，但蓋不過時間衝突", () => {
    expect(light(place("a"), { ...check("closed"), confirmed: { [key]: true } })).toBe("green");
    const short = place("a", { stayMin: 1000 });
    expect(light(short, { confirmed: { [key]: true } })).toBe("red");
  });
  it("摘要的確認比例包含待安排的地點", () => {
    const t = trip([place("a"), place("b")], { plan: { [D]: ["a"] }, ...check("open") });
    expect(summarize(buildSchedule(t, travel), t)).toMatchObject({ verified: 1, total: 2, unscheduled: 1 });
  });
});

describe("只重排一天", () => {
  const all = (ids: string[]): string[][] => (ids.length ? ids.flatMap((id) => all(ids.filter((x) => x !== id)).map((r) => [id, ...r])) : [[]]);
  const score = (t: Trip) => {
    const d = buildSchedule(t, travel).days[0];
    return { reds: d.items.flatMap((i) => i.issues).filter((i) => i.level === "red").length, min: d.travelMin };
  };
  it("不增減地點，衝突和車程跟逐一試過所有順序的最佳結果一樣", () => {
    const at = (lng: number) => ({ location: { lat: 26.2, lng } });
    const spots = [place("a", at(127.9)), place("b", at(127.7)), place("c", at(127.8)), place("d", at(128)), place("e", at(127.75))];
    const t = trip(spots, { plan: { [D]: ["a", "b", "c", "d", "e"] } });
    const seq = arrangeDay(t, D, travel);
    expect([...seq].sort()).toEqual(["a", "b", "c", "d", "e"]);
    const scores = all(["a", "b", "c", "d", "e"]).map((s) => score({ ...t, plan: { [D]: s } }));
    const reds = Math.min(...scores.map((s) => s.reds));
    expect(score({ ...t, plan: { [D]: seq } })).toEqual({ reds, min: Math.min(...scores.filter((s) => s.reds === reds).map((s) => s.min)) });
  });
  it("早打烊的先去", () => {
    const early = place("early", { hours: { source: "manual", weekly: weeklyHours([["09:00", "11:00"]]) } });
    const t = trip([place("late", { hours: { source: "manual", weekly: weeklyHours([["13:00", "20:00"]]) } }), early], { plan: { [D]: ["late", "early"] } });
    expect(arrangeDay(t, D, travel)).toEqual(["early", "late"]);
  });
});
