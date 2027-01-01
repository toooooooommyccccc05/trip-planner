/**
 * 排程核心：純函式，不連網、不用 LLM。
 *
 *  simulateDay  照給定的順序走一天，算出每一站的抵達、等待、離開時間與衝突
 *  autoSchedule 最近鄰居 + 時間窗建立初始解，再用搬移、對調、拆掉重排改善
 *
 * 時間一律是「當天 00:00 起的分鐘數」（目的地當地時間），超過 1440 代表隔天凌晨。
 */
import type {
  CarAnchor,
  DateStr,
  FlightAnchor,
  HotelAnchor,
  LatLng,
  MealSlot,
  Minutes,
  Place,
  TravelLookup,
  TravelTime,
  Trip,
} from "@/types";
import { fitVisit, ownIntervals } from "./hours";
import { addDays, dateRange, fmt, fmtDuration, toMin } from "./time";

export type LegMode = "drive" | "taxi" | "transit";
export type EventKind = "flight-arrive" | "flight-depart" | "car-pickup" | "car-return";

export interface DayEvent {
  id: string;
  kind: EventKind;
  label: string;
  note: string;
  location: LatLng | null;
  /** 最晚要到的時間；抵達班機則是落地時間 */
  start: Minutes;
  dwell: Minutes;
  anchor: FlightAnchor | CarAnchor;
}

export interface Issue {
  level: "red" | "yellow";
  code:
    | "closed_day"
    | "already_closed"
    | "too_short"
    | "late_for_event"
    | "late_for_booking"
    | "not_grounded"
    | "wrong_date"
    | "business_closed"
    | "hours_unknown"
    | "hours_assumed"
    | "slot_missed"
    | "location_unknown"
    | "hotel_late"
    | "day_overrun";
  text: string;
}

export interface Leg extends TravelTime {
  mode: LegMode;
}

interface ItemBase {
  id: string;
  leg: Leg | null;
  arrive: Minutes;
  start: Minutes;
  end: Minutes;
  wait: Minutes;
  waitReason?: "open" | "slot" | "booking" | "event";
  issues: Issue[];
}
export type PlaceItem = ItemBase & { type: "place"; place: Place };
export type EventItem = ItemBase & { type: "event"; event: DayEvent };
export type ScheduleItem = PlaceItem | EventItem;

export interface DayContext {
  date: DateStr;
  events: DayEvent[];
  startHotel: HotelAnchor | null;
  endHotel: HotelAnchor | null;
  dayStart: Minutes;
  dayEnd: Minutes;
  /** 退房日最晚離開飯店的時間 */
  leaveBy: Minutes | null;
  /** 入住日最晚抵達飯店的時間 */
  hotelUntil: Minutes | null;
  hasCarAtStart: boolean;
}

export interface DaySchedule {
  date: DateStr;
  context: DayContext;
  items: ScheduleItem[];
  leaveHotelAt: Minutes | null;
  hotelArrival: { hotel: HotelAnchor; leg: Leg; arrive: Minutes; issues: Issue[] } | null;
  endAt: Minutes;
  travelMin: number;
  waitMin: number;
}

export interface DaySuggestion {
  date: DateStr;
  open: boolean;
  /** 照目前的行程還塞得進去 */
  fits: boolean;
}

export interface Unscheduled {
  place: Place;
  reason: string;
  suggestions: DaySuggestion[];
}

export const SLOT_WINDOWS: Record<Exclude<MealSlot, "any">, { from: Minutes; to: Minutes; label: string }> = {
  breakfast: { from: 7 * 60, to: 10 * 60, label: "早餐" },
  lunch: { from: 11 * 60, to: 14 * 60, label: "午餐" },
  dinner: { from: 17 * 60, to: 20 * 60 + 30, label: "晚餐" },
};

export function closureKey(placeId: string, date: DateStr): string {
  return `${placeId}|${date}`;
}

// ───────────────────────── 每天的固定條件 ─────────────────────────

function toEvent(a: FlightAnchor | CarAnchor): DayEvent {
  const t = toMin(a.time);
  const base = { id: a.id, label: a.label, note: a.note, location: a.location, anchor: a, dwell: a.bufferMin };
  if (a.kind === "flight") {
    return a.direction === "arrive"
      ? { ...base, kind: "flight-arrive", start: t }
      : { ...base, kind: "flight-depart", start: t - a.bufferMin };
  }
  return { ...base, kind: a.action === "pickup" ? "car-pickup" : "car-return", start: t };
}

export function buildContexts(trip: Trip): DayContext[] {
  const dates = dateRange(trip.startDate, trip.endDate);
  const byDate = new Map<DateStr, DayEvent[]>(dates.map((d) => [d, []]));
  const moving = trip.anchors.filter((a) => a.kind !== "hotel");

  for (const a of moving) {
    const ev = toEvent(a);
    const prev = addDays(a.date, -1);
    // 凌晨起飛的班機，報到時間落在前一天深夜
    if (ev.start < 0 && byDate.has(prev)) byDate.get(prev)!.push({ ...ev, start: ev.start + 1440 });
    else byDate.get(a.date)?.push(ev);
  }

  const hotels = trip.anchors.filter((a) => a.kind === "hotel");
  const cars = moving
    .filter((a) => a.kind === "car")
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const dayStart = toMin(trip.dayStart);
  let dayEnd = toMin(trip.dayEnd);
  if (dayEnd <= dayStart) dayEnd += 1440;

  return dates.map((date) => {
    const startHotel = hotels.find((h) => h.checkInDate < date && date <= h.checkOutDate) ?? null;
    const endHotel = hotels.find((h) => h.checkInDate <= date && date < h.checkOutDate) ?? null;
    const lastCar = cars.filter((c) => c.date < date).at(-1);
    let hotelUntil: Minutes | null = null;
    if (endHotel && endHotel.checkInDate === date && endHotel.checkInUntil) {
      hotelUntil = toMin(endHotel.checkInUntil);
      if (hotelUntil < toMin(endHotel.checkInTime)) hotelUntil += 1440; // 00:00 = 當天午夜
    }
    return {
      date,
      events: byDate.get(date)!.sort((a, b) => a.start - b.start),
      startHotel,
      endHotel,
      dayStart,
      dayEnd,
      leaveBy: startHotel?.checkOutDate === date ? toMin(startHotel.checkOutTime) : null,
      hotelUntil,
      // 自駕但完全沒填租車資訊：視為自己有車
      hasCarAtStart: cars.length === 0 || lastCar?.action === "pickup",
    };
  });
}

/** 修正順序：移除不存在的 id、補上漏掉的固定行程、固定行程依時間先後排列 */
export function normalizeSequence(seq: string[], ctx: DayContext, places: Map<string, Place>): string[] {
  const events = new Map(ctx.events.map((e) => [e.id, e]));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of seq) {
    if (seen.has(id) || !(events.has(id) || places.has(id))) continue;
    seen.add(id);
    out.push(id);
  }
  for (const ev of ctx.events) {
    if (seen.has(ev.id)) continue;
    const prior = out.findLastIndex((id) => (events.get(id)?.start ?? Infinity) <= ev.start);
    const nextEvent = out.findIndex((id, i) => i > prior && events.has(id));
    const early = ev.kind === "flight-arrive" || ev.kind === "car-pickup";
    out.splice(early ? prior + 1 : nextEvent === -1 ? out.length : nextEvent, 0, ev.id);
  }
  const ordered = ctx.events.map((e) => e.id);
  let k = 0;
  return out.map((id) => (events.has(id) ? ordered[k++] : id));
}

// ───────────────────────── 模擬一天 ─────────────────────────

type SimTrip = Pick<Trip, "mode" | "confirmed">;

/** 後面有空檔時，最多睡到幾點再出門 */
const LATEST_START = 11 * 60;

/**
 * 照順序走一天。如果中途要乾等（例如晚餐還沒開），就晚一點出門，把空檔換成多睡一會；
 * 前提是不會因此多出任何衝突或提醒。
 */
export function simulateDay(
  seq: string[],
  ctx: DayContext,
  places: Map<string, Place>,
  trip: SimTrip,
  travel: TravelLookup,
): DaySchedule {
  const early = runDay(seq, ctx, places, trip, travel, 0);
  const waiting = early.items.find((i) => i.wait > 0);
  if (early.leaveHotelAt === null || !waiting || early.items[0].type === "event") return early;
  const latest = Math.min(LATEST_START, ctx.leaveBy ?? LATEST_START);
  const shift = Math.min(waiting.wait, latest - early.leaveHotelAt);
  if (shift <= 0) return early;
  const late = runDay(seq, ctx, places, trip, travel, shift);
  return countIssues(late) <= countIssues(early) ? late : early;
}

function countIssues(day: DaySchedule): number {
  return day.items.reduce((n, i) => n + i.issues.length, day.hotelArrival?.issues.length ?? 0);
}

function runDay(
  seq: string[],
  ctx: DayContext,
  places: Map<string, Place>,
  trip: SimTrip,
  travel: TravelLookup,
  startShift: Minutes,
): DaySchedule {
  const events = new Map(ctx.events.map((e) => [e.id, e]));
  const items: ScheduleItem[] = [];
  let loc: LatLng | null = ctx.startHotel?.location ?? null;
  let hasOrigin = ctx.startHotel !== null;
  let hasCar = ctx.hasCarAtStart;
  let t = ctx.dayStart;
  let leaveHotelAt: Minutes | null = null;
  let flying = false;
  let travelMin = 0;
  let waitMin = 0;

  const makeLeg = (to: LatLng | null): Leg | null => {
    if (!hasOrigin) return null;
    const mode: LegMode = trip.mode === "transit" ? "transit" : hasCar ? "drive" : "taxi";
    return { ...travel(loc, to), mode };
  };
  /** 第一段：不必太早出門，剛好趕上目標時間即可，但不能晚於退房時間 */
  const depart = (leg: Leg | null, target: Minutes) => {
    if (items.length > 0 || !ctx.startHotel) return;
    const ideal = target - (leg?.minutes ?? 0);
    let leave = Math.max(ctx.dayStart, ideal);
    if (ideal < ctx.dayStart && events.has(seq[0])) leave = ideal; // 一早的班機或取車
    if (ctx.leaveBy !== null) leave = Math.min(leave, ctx.leaveBy);
    leaveHotelAt = leave + startShift;
    t = leaveHotelAt;
  };

  seq.forEach((id, index) => {
    const ev = events.get(id);
    if (ev) {
      if (ev.kind === "flight-arrive") {
        items.push({ type: "event", id, event: ev, leg: null, arrive: ev.start, start: ev.start, end: ev.start + ev.dwell, wait: 0, issues: [] });
        t = ev.start + ev.dwell;
        flying = false;
      } else {
        const leg = makeLeg(ev.location);
        depart(leg, ev.start);
        if (!hasOrigin && items.length === 0) t = ev.start;
        const arrive = t + (leg?.minutes ?? 0);
        // 還車可以提早；取車和報到要等到約定時間
        const start = ev.kind === "car-return" ? arrive : Math.max(arrive, ev.start);
        const issues: Issue[] = [];
        if (arrive > ev.start) {
          issues.push({
            level: "red",
            code: "late_for_event",
            text: `會晚到 ${fmtDuration(arrive - ev.start)}（最晚 ${fmt(ev.start)}）`,
          });
        }
        if (leg?.source === "unknown") issues.push(unknownLocation());
        const wait = start - arrive;
        items.push({ type: "event", id, event: ev, leg, arrive, start, end: start + ev.dwell, wait, waitReason: wait > 0 ? "event" : undefined, issues });
        travelMin += leg?.minutes ?? 0;
        waitMin += wait;
        t = start + ev.dwell;
        if (ev.kind === "flight-depart") flying = true;
        if (ev.kind === "car-pickup") hasCar = true;
        if (ev.kind === "car-return") hasCar = false;
      }
      loc = ev.location;
      hasOrigin = true;
      return;
    }

    const place = places.get(id);
    if (!place) return;
    const issues: Issue[] = [];
    const leg = makeLeg(place.location);
    const slot = place.slot === "any" ? null : SLOT_WINDOWS[place.slot];
    const booking =
      place.reservedTime && place.fixedDate === ctx.date ? toMin(place.reservedTime) : null;
    const confirmed = trip.confirmed[closureKey(id, ctx.date)] === true;
    // 已人工確認營業、但資料說整天公休：以人工確認為準，時間改當未知
    const closedOnPaper = place.hours !== null && ownIntervals(place.hours, ctx.date).length === 0;
    const hours = confirmed && closedOnPaper ? null : place.hours;

    const firstOpen = hours ? ownIntervals(hours, ctx.date)[0]?.open : undefined;
    const notBefore = booking ?? slot?.from ?? -Infinity;
    depart(leg, Math.max(notBefore, firstOpen ?? ctx.dayStart, ctx.dayStart));

    const arrive = t + (leg?.minutes ?? 0);
    // 半夜還在跑的行程不必等到「隔天」的用餐時段
    const ready = Math.max(arrive, notBefore);
    let start = ready;
    let waitReason: ItemBase["waitReason"] =
      ready > arrive ? (booking !== null ? "booking" : "slot") : undefined;

    const nextFlight = seq.slice(index + 1).map((x) => events.get(x)).find((e) => e?.kind.startsWith("flight"));
    if (flying || nextFlight?.kind === "flight-arrive") {
      issues.push({
        level: "red",
        code: "not_grounded",
        text: flying ? "排在班機起飛之後" : "排在班機抵達之前",
      });
    }
    if (place.fixedDate && place.fixedDate !== ctx.date) {
      issues.push({ level: "red", code: "wrong_date", text: `這站指定要排在 ${place.fixedDate}` });
    }
    if (booking !== null && arrive > booking) {
      issues.push({
        level: "red",
        code: "late_for_booking",
        text: `會比訂位時間 ${fmt(booking)} 晚到 ${fmtDuration(arrive - booking)}`,
      });
    }
    if (place.businessStatus === "closed_permanently" || (place.businessStatus === "closed_temporarily" && !confirmed)) {
      issues.push({
        level: "red",
        code: "business_closed",
        text: place.businessStatus === "closed_permanently" ? "Google 標示已永久停業" : "Google 標示暫停營業",
      });
    }

    if (!hours) {
      issues.push({ level: "yellow", code: "hours_unknown", text: confirmed ? "已人工確認營業，但時段未知" : "沒有營業時間資料" });
    } else {
      const visit = fitVisit(hours, ctx.date, ready, place.stayMin, place.lastOrderMin);
      if (visit.kind === "closed_today") {
        issues.push({ level: "red", code: "closed_day", text: "這天公休" });
      } else if (visit.kind === "already_closed") {
        issues.push({
          level: "red",
          code: "already_closed",
          text: `${fmt(ready)} 才能開始，但${place.lastOrderMin ? "最後點餐" : "營業"}只到 ${fmt(visit.closedAt)}`,
        });
      } else {
        if (visit.wait > 0) waitReason = "open";
        start = visit.start;
        if (visit.kind === "too_short") {
          issues.push({
            level: "red",
            code: "too_short",
            text: `${fmt(visit.close)} 打烊，只能待 ${fmtDuration(visit.close - visit.start)}`,
          });
        }
      }
      if (hours.source === "assumed") {
        issues.push({ level: "yellow", code: "hours_assumed", text: "營業時間是假設值，還沒查證" });
      }
    }
    if (slot && start > slot.to) {
      issues.push({ level: "yellow", code: "slot_missed", text: `${fmt(start)} 已過${slot.label}時段` });
    }
    if (!place.location) issues.push(unknownLocation());

    const wait = start - arrive;
    const end = start + place.stayMin;
    items.push({ type: "place", id, place, leg, arrive, start, end, wait, waitReason, issues });
    travelMin += leg?.minutes ?? 0;
    waitMin += wait;
    t = end;
    loc = place.location;
    hasOrigin = true;
  });

  let hotelArrival: DaySchedule["hotelArrival"] = null;
  if (ctx.endHotel && !flying && items.length > 0) {
    const leg = makeLeg(ctx.endHotel.location)!;
    const arrive = t + leg.minutes;
    const issues: Issue[] = [];
    if (ctx.hotelUntil !== null && arrive > ctx.hotelUntil) {
      issues.push({ level: "red", code: "hotel_late", text: `超過最晚入住時間 ${fmt(ctx.hotelUntil)}` });
    } else if (arrive > ctx.dayEnd) {
      issues.push({ level: "yellow", code: "day_overrun", text: `比你設定的一天結束時間晚 ${fmtDuration(arrive - ctx.dayEnd)}` });
    }
    hotelArrival = { hotel: ctx.endHotel, leg, arrive, issues };
    travelMin += leg.minutes;
    t = arrive;
  }

  return { date: ctx.date, context: ctx, items, leaveHotelAt, hotelArrival, endAt: t, travelMin, waitMin };
}

function unknownLocation(): Issue {
  return { level: "yellow", code: "location_unknown", text: "沒有座標，車程先用 25 分鐘假設" };
}

// ───────────────────────── 自動排程 ─────────────────────────

const COST = { red: 5000, unscheduled: 1500, slotMissed: 120, backToBackMeals: 60, wait: 0.25, noCar: 2, balance: 0.0025, suspected: 200 };

function dayCost(day: DaySchedule, trip: Trip): number {
  let cost = day.travelMin;
  let load = day.travelMin;
  let prevMealEnd = -Infinity;
  for (const item of day.items) {
    for (const i of item.issues) {
      if (i.level === "red") cost += COST.red;
      if (i.code === "slot_missed") cost += COST.slotMissed;
    }
    // 提早到機場不算浪費，等店家開門才算
    if (item.waitReason !== "event") cost += item.wait * COST.wait;
    if (item.leg?.mode === "taxi") cost += item.leg.minutes * COST.noCar;
    if (item.type !== "place") continue;
    load += item.place.stayMin;
    if (trip.closures[closureKey(item.id, day.date)]?.status === "suspected_closure") cost += COST.suspected;
    if (item.place.category === "restaurant") {
      if (item.start - prevMealEnd < 90) cost += COST.backToBackMeals;
      prevMealEnd = item.end;
    }
  }
  for (const i of day.hotelArrival?.issues ?? []) {
    cost += i.level === "red" || i.code === "day_overrun" ? COST.red : 0;
  }
  // 平方項讓工作量分散到各天，而不是全部塞在第一天
  return cost + load * load * COST.balance;
}

/** 公告公休（且沒有人工確認）的日子不排 */
export function blockedByClosure(trip: Trip, placeId: string, date: DateStr): boolean {
  const key = closureKey(placeId, date);
  return trip.closures[key]?.status === "closed" && !trip.confirmed[key];
}

function allowedOn(trip: Trip, place: Place, date: DateStr): boolean {
  if (place.fixedDate && place.fixedDate !== date) return false;
  return !blockedByClosure(trip, place.id, date);
}

function insertAt(seq: string[], id: string, pos: number): string[] {
  return [...seq.slice(0, pos), id, ...seq.slice(pos)];
}

interface Solution {
  plan: string[][];
  costs: number[];
  remaining: Set<string>;
}

/** 固定種子的亂數：同樣的輸入永遠排出同樣的結果 */
function seededRandom(seed: number): () => number {
  let x = seed;
  return () => {
    x = (x * 1664525 + 1013904223) % 4294967296;
    return x / 4294967296;
  };
}

export function autoSchedule(trip: Trip, travel: TravelLookup): Record<DateStr, string[]> {
  const contexts = buildContexts(trip);
  const places = new Map(trip.places.map((p) => [p.id, p]));
  if (!contexts.length) return {};

  const evaluate = (seq: string[], d: number) => dayCost(simulateDay(seq, contexts[d], places, trip, travel), trip);
  const allowed = new Map(
    trip.places.map((p) => [p.id, contexts.flatMap((c, d) => (allowedOn(trip, p, c.date) ? [d] : []))]),
  );
  const total = (s: Solution) => s.costs.reduce((a, b) => a + b, 0) + s.remaining.size * COST.unscheduled;
  const clone = (s: Solution): Solution => ({
    plan: s.plan.map((d) => [...d]),
    costs: [...s.costs],
    remaining: new Set(s.remaining),
  });

  /** 所有允許的日子與位置裡，增加成本最少的插入點；會撞時間的不算 */
  const cheapest = (s: Solution, id: string) => {
    let best: { d: number; seq: string[]; cost: number; delta: number } | null = null;
    for (const d of allowed.get(id)!) {
      for (let pos = 0; pos <= s.plan[d].length; pos++) {
        const seq = insertAt(s.plan[d], id, pos);
        const cost = evaluate(seq, d);
        const delta = cost - s.costs[d];
        if (delta < COST.unscheduled && (!best || delta < best.delta)) best = { d, seq, cost, delta };
      }
    }
    return best;
  };
  const remove = (s: Solution, id: string) => {
    const d = s.plan.findIndex((seq) => seq.includes(id));
    if (d < 0) return;
    s.plan[d] = s.plan[d].filter((x) => x !== id);
    s.costs[d] = evaluate(s.plan[d], d);
    s.remaining.add(id);
  };
  const insert = (s: Solution, id: string) => {
    const spot = cheapest(s, id);
    if (!spot) return;
    s.plan[spot.d] = spot.seq;
    s.costs[spot.d] = spot.cost;
    s.remaining.delete(id);
  };

  // 1. 最近鄰居 + 時間窗：從各天目前的最後一站出發，挑增加成本最少、且不會撞時間的下一站
  const nearestNeighbour = (): Solution => {
    const plan = contexts.map((ctx) => normalizeSequence([], ctx, places));
    const s: Solution = { plan, costs: plan.map(evaluate), remaining: new Set(places.keys()) };
    const cursor = plan.map(() => 0);
    for (;;) {
      let best: { id: string; d: number; pos: number; cost: number; delta: number } | null = null;
      for (const id of s.remaining) {
        for (const d of allowed.get(id)!) {
          for (let pos = cursor[d]; pos <= s.plan[d].length; pos++) {
            const cost = evaluate(insertAt(s.plan[d], id, pos), d);
            const delta = cost - s.costs[d];
            if (delta < COST.unscheduled && (!best || delta < best.delta)) best = { id, d, pos, cost, delta };
          }
        }
      }
      if (!best) return s;
      s.plan[best.d] = insertAt(s.plan[best.d], best.id, best.pos);
      s.costs[best.d] = best.cost;
      cursor[best.d] = best.pos + 1;
      s.remaining.delete(best.id);
    }
  };

  // 2. 逐一搬到更好的位置，直到沒有改善
  const polish = (s: Solution): Solution => {
    let current = s;
    for (let pass = 0; pass < 10; pass++) {
      const before = total(current);
      for (const id of places.keys()) {
        const next = clone(current);
        remove(next, id);
        insert(next, id);
        if (total(next) < total(current) - 0.5) current = next;
      }
      if (total(current) > before - 0.5) break;
    }
    return current;
  };

  let current = polish(nearestNeighbour());
  let best = current;

  // 3. 最近鄰居看不到後面，常會漏排或把某天空著。反覆拆掉幾站（或整天）再重排，跳出局部最佳
  const ids = [...places.keys()];
  const random = seededRandom(20270116);
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const rounds = ids.length < 2 ? 0 : Math.max(60, Math.round(6000 / ids.length));
  for (let round = 0; round < rounds; round++) {
    const next = clone(current);
    if (random() < 0.3) {
      for (const id of pick(next.plan).filter((x) => places.has(x))) remove(next, id);
    } else {
      const count = 1 + Math.floor(random() * Math.min(6, ids.length));
      for (let i = 0; i < count; i++) remove(next, pick(ids));
    }
    // 可排的日子越少的越先放，其餘隨機
    const order = [...next.remaining]
      .map((id) => ({ id, key: allowed.get(id)!.length + random() * contexts.length }))
      .sort((a, b) => a.key - b.key);
    for (const { id } of order) insert(next, id);
    // 偶爾接受稍差的解，才走得出死路
    const slack = 60 * (1 - round / rounds) * random();
    if (total(next) < total(current) + slack) current = next;
    if (total(current) < total(best) - 0.5) best = current;
  }
  best = polish(best);

  return Object.fromEntries(contexts.map((c, d) => [c.date, best.plan[d]]));
}

// ───────────────────────── 整趟行程 ─────────────────────────

export interface TripSchedule {
  days: DaySchedule[];
  unscheduled: Unscheduled[];
}

export function buildSchedule(trip: Trip, travel: TravelLookup): TripSchedule {
  const contexts = buildContexts(trip);
  const places = new Map(trip.places.map((p) => [p.id, p]));
  const used = new Set<string>();
  const days = contexts.map((ctx) => {
    const seq = normalizeSequence(trip.plan[ctx.date] ?? [], ctx, places).filter((id) => {
      if (!places.has(id)) return true;
      if (used.has(id)) return false;
      used.add(id);
      return true;
    });
    return simulateDay(seq, ctx, places, trip, travel);
  });
  const unscheduled = trip.places
    .filter((p) => !used.has(p.id))
    .map((place) => {
      const suggestions = suggestDays(trip, place, days, travel);
      return { place, reason: explain(trip, place, suggestions), suggestions };
    });
  return { days, unscheduled };
}

/** 每一天能不能去：有沒有開、照現在的行程塞不塞得下 */
export function suggestDays(trip: Trip, place: Place, days: DaySchedule[], travel: TravelLookup): DaySuggestion[] {
  const places = new Map(trip.places.map((p) => [p.id, p]));
  return days.map((day) => {
    const { date, context } = day;
    const confirmed = trip.confirmed[closureKey(place.id, date)];
    const open =
      place.businessStatus !== "closed_permanently" &&
      !blockedByClosure(trip, place.id, date) &&
      (!place.hours || confirmed || ownIntervals(place.hours, date).length > 0);
    if (!open) return { date, open, fits: false };
    const seq = day.items.map((i) => i.id).filter((id) => id !== place.id);
    const reds = (s: DaySchedule) =>
      s.items.reduce((n, i) => n + i.issues.filter((x) => x.level === "red").length, 0) +
      (s.hotelArrival?.issues.length ?? 0);
    const before = reds(simulateDay(seq, context, places, trip, travel));
    const fits = Array.from({ length: seq.length + 1 }, (_, pos) => insertAt(seq, place.id, pos)).some(
      (s) => reds(simulateDay(s, context, places, trip, travel)) <= before,
    );
    return { date, open, fits };
  });
}

/** 把地點放進某一天增加成本最少的位置 */
export function bestInsert(trip: Trip, placeId: string, date: DateStr, travel: TravelLookup): string[] {
  const ctx = buildContexts(trip).find((c) => c.date === date);
  const places = new Map(trip.places.map((p) => [p.id, p]));
  if (!ctx) return trip.plan[date] ?? [];
  const base = normalizeSequence(trip.plan[date] ?? [], ctx, places).filter((id) => id !== placeId);
  let best = { seq: insertAt(base, placeId, base.length), cost: Infinity };
  for (let pos = 0; pos <= base.length; pos++) {
    const seq = insertAt(base, placeId, pos);
    const cost = dayCost(simulateDay(seq, ctx, places, trip, travel), trip);
    if (cost < best.cost) best = { seq, cost };
  }
  return best.seq;
}

/** 只重排某一天的順序：不增減地點，依營業時間、用餐時段和車程找最划算的走法 */
export function arrangeDay(trip: Trip, date: DateStr, travel: TravelLookup): string[] {
  const ctx = buildContexts(trip).find((c) => c.date === date);
  const places = new Map(trip.places.map((p) => [p.id, p]));
  if (!ctx) return trip.plan[date] ?? [];
  const evaluate = (seq: string[]) => dayCost(simulateDay(seq, ctx, places, trip, travel), trip);
  const original = normalizeSequence(trip.plan[date] ?? [], ctx, places);
  const ids = original.filter((id) => places.has(id));
  const put = (seq: string[], id: string) => {
    let best = { seq: insertAt(seq, id, 0), cost: Infinity };
    for (let pos = 0; pos <= seq.length; pos++) {
      const next = insertAt(seq, id, pos);
      const cost = evaluate(next);
      if (cost < best.cost) best = { seq: next, cost };
    }
    return best;
  };

  let best = { seq: original, cost: evaluate(original) };
  const random = seededRandom(20270116);
  // 換不同的放入順序重來幾次，每次再逐站微調，避免卡在局部最佳
  for (let round = 0; round < (ids.length < 2 ? ids.length : 40); round++) {
    const order = ids.map((id) => ({ id, key: random() })).sort((a, b) => a.key - b.key);
    let current = { seq: normalizeSequence([], ctx, places), cost: Infinity };
    for (const { id } of order) current = put(current.seq, id);
    for (let improved = true; improved; ) {
      improved = false;
      for (const id of ids) {
        const next = put(current.seq.filter((x) => x !== id), id);
        if (next.cost < current.cost - 0.5) [current, improved] = [next, true];
      }
    }
    if (current.cost < best.cost - 0.5) best = current;
  }
  return best.seq;
}

function explain(trip: Trip, place: Place, suggestions: DaySuggestion[]): string {
  if (place.businessStatus === "closed_permanently") return "Google 標示已永久停業";
  const allowed = place.fixedDate ? suggestions.filter((s) => s.date === place.fixedDate) : suggestions;
  if (!allowed.length) return "指定日期不在旅程期間內";
  const blocked = allowed.filter((s) => blockedByClosure(trip, place.id, s.date));
  const notice = blocked.length
    ? `${blocked.map((s) => s.date.slice(5).replace("-", "/")).join("、")} 查到公休公告`
    : "";
  if (!allowed.some((s) => s.open)) {
    if (notice) return allowed.length > blocked.length ? `${notice}，其他天也公休` : notice;
    return place.fixedDate ? "指定的日期公休" : "可以排的日子都公休";
  }
  if (allowed.some((s) => s.fits)) return notice || "還沒排進行程";
  return notice ? `${notice}，其他天時間排不下` : "有營業的日子時間都排不下";
}
