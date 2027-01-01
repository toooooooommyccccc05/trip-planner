"use client";

import type { Capabilities, ClosureCheck, DateStr, LatLng, Place, PlaceCheck, TravelTime, Trip } from "@/types";
import { makeLookup, pairKey, pointKey } from "./geo";
import { searchName } from "./links";
import { checkClosure } from "./providers/closure";
import { checkPlace } from "./providers/places";
import { travelTimes, type TravelQuery } from "./providers/routes";
import { arrangeDay, autoSchedule, bestInsert, buildSchedule, closureKey } from "./scheduler";
import { getState, IS_STATIC, setState, updateTrip } from "./store";
import { fmtDate, zonedToUtc } from "./time";

const DAY = 24 * 60 * 60 * 1000;
export const isFresh = (at: string | undefined) => at !== undefined && Date.now() - Date.parse(at) < DAY;

// ── 查詢：靜態網站直接呼叫（用使用者自己的金鑰），伺服器模式走 /api ──

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-access-code": getState().keys.accessCode },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `查詢失敗（${res.status}）`);
  return data as T;
}

export function queryPlace(p: Pick<Place, "name" | "originalName" | "city" | "category" | "location">, force = false): Promise<PlaceCheck> {
  const { trip, keys } = getState();
  const q = { name: searchName(p).trim(), city: p.city.trim(), category: p.category, timezone: trip.timezone, near: p.location };
  return IS_STATIC ? checkPlace(q, keys.maps || undefined) : post("/api/check-place", { ...q, force });
}

function queryClosure(p: Place, date: DateStr, force: boolean): Promise<ClosureCheck> {
  const { keys } = getState();
  const q = { name: searchName(p), city: p.city, date, address: p.address };
  return IS_STATIC ? checkClosure(q, keys.gemini || undefined, keys.model || undefined) : post("/api/check-closure", { ...q, force });
}

function queryTravel(q: TravelQuery): Promise<{ times: Record<string, TravelTime>; warning?: string }> {
  return IS_STATIC ? travelTimes(q, getState().keys.maps || undefined) : post("/api/travel-times", q);
}

export async function loadCapabilities() {
  if (IS_STATIC) return;
  const caps = await fetch("/api/capabilities").then((r) => r.json() as Promise<Capabilities>).catch(() => null);
  if (caps) setState({ capabilities: caps });
}

// ── 小工具 ──

async function pool<T>(items: T[], size: number, run: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(size, queue.length) }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await run(item);
    }),
  );
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const message = (e: unknown) =>
  e instanceof Error ? (e.name === "TimeoutError" ? "查詢逾時" : e.name === "TypeError" ? "連不上查詢服務" : e.message) : "查詢失敗";

async function exclusive(label: string, run: () => Promise<{ text: string; tone: "info" | "error" } | null>) {
  if (getState().busy) return;
  setState({ busy: label, notice: null });
  try {
    setState({ notice: await run() });
  } catch (e) {
    setState({ notice: { text: message(e), tone: "error" } });
  } finally {
    setState({ busy: null });
  }
}

export function currentLookup(trip: Trip = getState().trip) {
  return makeLookup(getState().travel, trip.mode, trip.travelBufferPct);
}

/** 把查到的店家資料併入：手動填的時間與座標永遠優先 */
export function mergePlace(p: Place, r: PlaceCheck): Place {
  const useHours = r.hours && (p.hours === null || (p.hours.source !== "manual" && r.source !== "assumed"));
  return {
    ...p,
    location: p.location ?? r.location,
    hours: useHours ? r.hours : p.hours,
    ...(r.source === "google"
      ? { address: r.address ?? p.address, googlePlaceId: r.googlePlaceId, mapsUrl: r.mapsUrl, businessStatus: r.businessStatus }
      : {}),
  };
}

// ── 動作 ──

async function fillPlaces(force: boolean): Promise<string[]> {
  const { trip, capabilities } = getState();
  const targets = trip.places.filter((p) => {
    if (p.hours?.source === "mock") return !p.location;
    if (!capabilities.places) return !p.location || !p.hours;
    return force || !p.googlePlaceId || (p.hours?.source === "google" && !isFresh(p.hours.checkedAt));
  });
  const errors: string[] = [];
  let done = 0;
  await pool(targets, capabilities.places ? 3 : 1, async (p) => {
    setState({ busy: `查店家資料 ${++done}/${targets.length}` });
    try {
      const r = await queryPlace(p, force);
      updateTrip((t) => ({ ...t, places: t.places.map((x) => (x.id === p.id && x.name === p.name ? mergePlace(x, r) : x)) }));
      if (!r.location && !p.location) errors.push(`${p.name}：找不到座標`);
      if (!capabilities.places && !p.location && done < targets.length) await sleep(1100); // OpenStreetMap 每秒 1 次
    } catch (e) {
      errors.push(`${p.name}：${message(e)}`);
    }
  });
  return errors;
}

/** 只查還沒有的車程，減少用量 */
async function fillTravel(): Promise<string | undefined> {
  const { trip } = getState();
  const points = [
    ...new Map(
      [...trip.places, ...trip.anchors]
        .map((x) => x.location)
        .filter((l): l is LatLng => l !== null)
        .map((l) => [pointKey(l), l]),
    ).values(),
  ].slice(0, 100);
  const has = (a: LatLng, b: LatLng) => pairKey(a, b, trip.mode) in getState().travel;
  const known: LatLng[] = [];
  const fresh: LatLng[] = [];
  for (const p of points) (known.every((k) => has(k, p) && has(p, k)) && points.some((q) => q !== p && has(p, q)) ? known : fresh).push(p);
  if (!fresh.length || points.length < 2) return;

  setState({ busy: "查車程" });
  const start = zonedToUtc(trip.startDate, "10:00", trip.timezone);
  const departureTime = start.getTime() > Date.now() ? start.toISOString() : undefined;
  const first = await queryTravel({ origins: fresh, destinations: points, mode: trip.mode, departureTime });
  let times = first.times;
  if (known.length && !first.warning) {
    times = { ...times, ...(await queryTravel({ origins: known, destinations: fresh, mode: trip.mode, departureTime })).times };
  }
  setState({ travel: { ...getState().travel, ...times } });
  return first.warning;
}

function summaryNotice(errors: string[], ok: string): { text: string; tone: "info" | "error" } {
  if (!errors.length) return { text: ok, tone: "info" };
  return { text: `${errors.slice(0, 3).join("；")}${errors.length > 3 ? `，還有 ${errors.length - 3} 項` : ""}`, tone: "error" };
}

export function runAutoSchedule() {
  return exclusive("準備排程", async () => {
    const before = getState().trip;
    const errors = await fillPlaces(false);
    const warning = await fillTravel().catch(message);
    setState({ busy: "計算順序" });
    await sleep(30); // 讓畫面先更新，計算會佔用主執行緒
    const trip = getState().trip;
    const plan = autoSchedule(trip, currentLookup(trip));
    setState({ trip: { ...trip, plan }, undo: { label: "已重新排程", trip: before } });
    const result = buildSchedule({ ...trip, plan }, currentLookup(trip));
    const left = result.unscheduled.length;
    const moved = result.days.flatMap((d) => d.items.filter((i) => i.type === "place" && !trip.closures[closureKey(i.id, d.date)])).length;
    if (errors.length) return summaryNotice(errors, "");
    if (left) return { text: `${left} 個地點排不進去，原因列在「待安排」`, tone: "info" };
    if (moved && Object.keys(trip.closures).length) return { text: `${moved} 站換了日期，還沒查那天的公告，請再按一次「查核營業」`, tone: "info" };
    return warning ? { text: warning, tone: "info" } : null;
  });
}

export function runChecks(force = false) {
  return exclusive("準備查核", async () => {
    const errors = await fillPlaces(force);
    await fillTravel().catch(() => undefined);
    const { trip, capabilities } = getState();
    const visits = buildSchedule(trip, currentLookup(trip)).days.flatMap((d) =>
      d.items.flatMap((i) => (i.type === "place" ? [{ place: i.place, date: d.date }] : [])),
    );
    const targets = visits.filter(({ place, date }) => {
      const c = trip.closures[closureKey(place.id, date)];
      return force || !c || !isFresh(c.checkedAt) || (c.origin === "none" && capabilities.gemini);
    });
    let done = 0;
    await pool(targets, capabilities.gemini ? 3 : 8, async ({ place, date }) => {
      setState({ busy: `查公休公告 ${++done}/${targets.length}` });
      try {
        await storeClosure(place, date, force);
      } catch (e) {
        errors.push(`${place.name}：${message(e)}`);
      }
    });
    if (!visits.length) return { text: "還沒有排好的地點，請先按「自動排程」", tone: "info" };
    return summaryNotice(errors, targets.length ? `查完 ${targets.length} 站` : "24 小時內都查過了，沒有重複查詢");
  });
}

async function storeClosure(place: Place, date: DateStr, force: boolean) {
  const result = await queryClosure(place, date, force);
  updateTrip((t) => {
    const same = t.places.some((p) => p.id === place.id && p.name === place.name);
    return same ? { ...t, closures: { ...t.closures, [closureKey(place.id, date)]: result } } : t;
  });
}

export function recheckPlace(place: Place, date: DateStr) {
  return exclusive(`重查 ${place.name}`, async () => {
    const r = await queryPlace(place, true);
    updateTrip((t) => ({ ...t, places: t.places.map((x) => (x.id === place.id ? mergePlace(x, r) : x)) }));
    await storeClosure(place, date, true);
    return { text: `${place.name} 重查完成`, tone: "info" };
  });
}

export function setConfirmed(placeId: string, date: DateStr, value: boolean) {
  updateTrip((t) => {
    const confirmed = { ...t.confirmed };
    if (value) confirmed[closureKey(placeId, date)] = true;
    else delete confirmed[closureKey(placeId, date)];
    return { ...t, confirmed };
  });
}

export function removePlace(place: Pick<Place, "id" | "name">) {
  updateTrip((t) => ({ ...t, places: t.places.filter((p) => p.id !== place.id) }), `已刪除「${place.name}」`);
}

/** 把地點從原本的日子拿出來。指定日期的地點被手動移到別天時，以最新的決定為準 */
function takeOut(t: Trip, id: string, date: DateStr | null): Trip {
  return {
    ...t,
    places: t.places.map((p) => (p.id === id && date && p.fixedDate && p.fixedDate !== date ? { ...p, fixedDate: undefined, reservedTime: undefined } : p)),
    plan: Object.fromEntries(Object.entries(t.plan).map(([d, seq]) => [d, seq.filter((x) => x !== id)])),
  };
}

const movedLabel = (place: Place, date: DateStr | null) => `已把「${place.name}」移到${date ? ` ${fmtDate(date)}` : "待安排"}`;

/** 移到某天，自動挑最順路的位置；date 為 null 代表移到待安排 */
export function movePlace(place: Place, date: DateStr | null) {
  updateTrip((t) => {
    const next = takeOut(t, place.id, date);
    return date ? { ...next, plan: { ...next.plan, [date]: bestInsert(next, place.id, date, currentLookup(t)) } } : next;
  }, movedLabel(place, date));
}

/** 移到某天的指定順序 */
export function placeAt(place: Place, date: DateStr, seq: string[]) {
  updateTrip((t) => {
    const next = takeOut(t, place.id, date);
    return { ...next, plan: { ...next.plan, [date]: seq } };
  }, getState().trip.plan[date]?.includes(place.id) ? `已調整「${place.name}」的順序` : movedLabel(place, date));
}

/** 把選好的地點放進某一天，再重排那天的順序。沒有選地點就只重排。回傳有沒有排成 */
export async function arrangeInto(date: DateStr, ids: string[] = []): Promise<boolean> {
  let done = false;
  await exclusive("計算順序", async () => {
    const before = getState().trip;
    const errors = await fillPlaces(false);
    await fillTravel().catch(() => undefined); // 查不到車程就用直線距離估
    setState({ busy: "計算順序" });
    await sleep(30);
    const trip = ids.reduce((t, id) => takeOut(t, id, date), getState().trip);
    const filled = { ...trip, plan: { ...trip.plan, [date]: [...(trip.plan[date] ?? []), ...ids] } };
    const next = { ...filled, plan: { ...filled.plan, [date]: arrangeDay(filled, date, currentLookup(filled)) } };
    const day = buildSchedule(next, currentLookup(next)).days.find((d) => d.date === date);
    const stops = day?.items.filter((i) => i.type === "place") ?? [];
    const clashes = (day?.items ?? []).flatMap((i) => {
      const red = i.issues.find((x) => x.level === "red");
      return red ? [`${i.type === "place" ? i.place.name : i.event.label}：${red.text}`] : [];
    });
    const label = `已排好 ${fmtDate(date)}，共 ${stops.length} 站`;
    setState({ trip: next, undo: { label: clashes.length ? `${label}。${clashes.length} 站有衝突，${clashes[0]}` : label, trip: before } });
    done = true;
    return errors.length ? summaryNotice(errors, "") : null;
  });
  return done;
}

/** 一次把多個地點移到待安排 */
export function unschedule(ids: string[]) {
  updateTrip((t) => ids.reduce((x, id) => takeOut(x, id, null), t), `已把 ${ids.length} 個地點移到待安排`);
}

export function reorderDay(date: DateStr, seq: string[]) {
  updateTrip((t) => ({ ...t, plan: { ...t.plan, [date]: seq } }));
}

export function savePlace(place: Place) {
  updateTrip((t) => {
    const old = t.places.find((p) => p.id === place.id);
    if (!old) return { ...t, places: [...t.places, place] };
    // 換了店名或城市，之前查到的結果就不能用了
    const renamed = searchName(old) !== searchName(place) || old.city !== place.city;
    const drop = <V,>(r: Record<string, V>) =>
      renamed ? Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith(`${place.id}|`))) : r;
    const next = renamed
      ? {
          ...place,
          // 座標若是查舊店名得到的，也要重查
          location: old.googlePlaceId && old.location === place.location ? null : place.location,
          googlePlaceId: undefined, mapsUrl: undefined, address: undefined, businessStatus: undefined,
          hours: place.hours?.source === "manual" ? place.hours : null,
        }
      : place;
    return { ...t, places: t.places.map((p) => (p.id === place.id ? next : p)), closures: drop(t.closures), confirmed: drop(t.confirmed) };
  });
}
