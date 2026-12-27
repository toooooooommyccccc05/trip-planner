/** 地圖上的站點與標籤位置：純函式，不碰地圖套件，任何國家都適用 */
import type { LatLng } from "@/types";
import { haversineKm } from "./geo";
import type { DaySchedule, EventKind } from "./scheduler";
import { fmt } from "./time";

export type StopIcon = "restaurant" | "attraction" | "shopping" | "hotel" | EventKind;

export interface MapStop {
  id: string;
  time: string;
  name: string;
  icon: StopIcon;
  location: LatLng;
  /** 與清單相同的編號；固定行程沒有 */
  number?: number;
}

/** 同一個地點（例如早上離開、晚上回來的飯店）合併成一個圖示 */
export interface MapNode {
  key: string;
  location: LatLng;
  icon: StopIcon;
  time: string;
  name: string;
  /** 例如「3」；兩站在同一處是「3·4」；固定行程是空字串 */
  number: string;
  stopIds: string[];
}

export function dayStops(day: DaySchedule): { stops: MapStop[]; missing: number } {
  const stops: MapStop[] = [];
  let missing = 0;
  let count = 0;
  const add = (s: Omit<MapStop, "location">, location: LatLng | null) => {
    if (location) stops.push({ ...s, location });
    else missing++;
  };
  const { startHotel } = day.context;
  if (startHotel && day.items.length) {
    add({ id: "hotel-start", time: day.leaveHotelAt === null ? "" : fmt(day.leaveHotelAt), name: startHotel.label || "住宿", icon: "hotel" }, startHotel.location);
  }
  for (const i of day.items) {
    if (i.type === "place") add({ id: i.id, time: fmt(i.start), name: i.place.name, icon: i.place.category, number: ++count }, i.place.location);
    else add({ id: i.id, time: fmt(i.start), name: i.event.label || "固定行程", icon: i.event.kind }, i.event.location);
  }
  if (day.hotelArrival) {
    const { hotel, arrive } = day.hotelArrival;
    add({ id: "hotel-end", time: fmt(arrive), name: hotel.label || "住宿", icon: "hotel" }, hotel.location);
  }
  return { stops, missing };
}

/** path 是依序經過的節點索引 */
export function mergeStops(stops: MapStop[]): { nodes: MapNode[]; path: number[] } {
  const nodes: (MapNode & { names: string[]; times: string[]; numbers: number[] })[] = [];
  const path: number[] = [];
  for (const s of stops) {
    let i = nodes.findIndex((n) => haversineKm(n.location, s.location) < 0.12);
    if (i < 0) {
      i = nodes.length;
      nodes.push({ key: s.id, location: s.location, icon: s.icon, time: "", name: "", number: "", stopIds: [], names: [], times: [], numbers: [] });
    }
    const n = nodes[i];
    if (!n.names.includes(s.name)) n.names.push(s.name);
    if (s.time) n.times.push(s.time);
    if (s.number) n.numbers.push(s.number);
    n.stopIds.push(s.id);
    if (path[path.length - 1] !== i) path.push(i);
  }
  return {
    path,
    nodes: nodes.map(({ names, times, numbers, ...n }) => ({
      ...n,
      name: names.join("、"),
      number: numbers.join("·"),
      // 回到同一個地點顯示兩個時間；相鄰的兩家店只顯示第一個
      time: names.length === 1 ? times.join("、") : (times[0] ?? ""),
    })),
  };
}

export type Bounds = [west: number, south: number, east: number, north: number];

export function boundsOf(points: LatLng[]): Bounds {
  // 跨國際換日線時改用 0–360 度，才不會繞地球一圈
  const lngs = points.map((p) => p.lng);
  const wrap = Math.max(...lngs) - Math.min(...lngs) > 180;
  const xs = wrap ? lngs.map((x) => (x < 0 ? x + 360 : x)) : lngs;
  const lats = points.map((p) => p.lat);
  return [Math.min(...xs), Math.min(...lats), Math.max(...xs), Math.max(...lats)];
}

/**
 * 一天的起點常是很遠的飯店，全部塞進畫面會讓其他站擠成一團。
 * 拿掉起點能讓範圍縮到一半以下時，就先對準其他站，線會從畫面外連進來。
 */
export function focusPoints(points: LatLng[]): LatLng[] {
  if (points.length < 4) return points;
  const span = (list: LatLng[]) => {
    const [w, s, e, n] = boundsOf(list);
    return Math.max(e - w, mercY(n) - mercY(s));
  };
  const rest = points.slice(1);
  return span(rest) < span(points) * 0.5 ? rest : points;
}

const mercY = (lat: number) => (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360));

/** 底圖載入前（或載不到時）用的投影，與底圖同樣是麥卡托 */
export function fitProjection(b: Bounds, width: number, height: number, pad: number) {
  const [w, s, e, n] = b;
  const [y0, y1] = [mercY(s), mercY(n)];
  const min = 0.02;
  const k = Math.min((width - 2 * pad) / Math.max(e - w, min), (height - 2 * pad) / Math.max(y1 - y0, min));
  return (p: LatLng): Point => {
    const x = p.lng < w - 180 ? p.lng + 360 : p.lng;
    return { x: width / 2 + (x - (w + e) / 2) * k, y: height / 2 - (mercY(p.lat) - (y0 + y1) / 2) * k };
  };
}

export interface Point {
  x: number;
  y: number;
}
export interface LabelInput extends Point {
  /** 標籤寬度 */
  w: number;
}
/** 都是相對於原始位置的位移，移動地圖時不用重算 */
export interface Placement {
  dx: number;
  dy: number;
  lx: number;
  ly: number;
  leader: boolean;
}

function distanceToSegment(q: Point, a: Point, b: Point): number {
  const [vx, vy] = [b.x - a.x, b.y - a.y];
  const u = Math.max(0, Math.min(1, ((q.x - a.x) * vx + (q.y - a.y) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(a.x + u * vx - q.x, a.y + u * vy - q.y);
}

export const PIN = 16;
export const LABEL_H = 28;

/** 先把重疊的圖示推開，再替每個標籤找不會蓋到別人的位置 */
export function placeLabels(input: LabelInput[], width: number, height: number, reserved: number[][] = []): Placement[] {
  const pts = input.map((p) => ({ ...p }));
  const gap = 2 * PIN + 6;
  for (let round = 0; round < 120; round++) {
    let moved = false;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const [a, b] = [pts[i], pts[j]];
        let [dx, dy] = [b.x - a.x, b.y - a.y];
        let d = Math.hypot(dx, dy);
        if (d >= gap) continue;
        if (d < 0.01) [dx, dy, d] = [1, 0.3, 1];
        const f = (gap - d) / 2 + 0.1;
        a.x -= (dx / d) * f;
        a.y -= (dy / d) * f;
        b.x += (dx / d) * f;
        b.y += (dy / d) * f;
        moved = true;
      }
    }
    if (!moved) break;
  }

  const boxes = [...reserved, ...pts.map((p) => [p.x - PIN, p.y - PIN, p.x + PIN, p.y + PIN])];
  return pts.map((p, index) => {
    let best = { x: p.x + PIN + 5, y: p.y - LABEL_H / 2, r: 0, cost: Infinity };
    for (const r of [0, 26, 54, 90, 130]) {
      for (let a = 0; a < 16; a++) {
        const [cos, sin] = [Math.cos((a * Math.PI) / 8), Math.sin((a * Math.PI) / 8)];
        const x = p.x + cos * (PIN + 5 + r) + (cos > 0.3 ? 0 : cos < -0.3 ? -p.w : -p.w / 2);
        const y = p.y + sin * (PIN + 5 + r) + (sin > 0.3 ? 0 : sin < -0.3 ? -LABEL_H : -LABEL_H / 2);
        let cost = r + a * 0.1;
        // 超出畫面看不到，代價最高
        cost += 40 * (Math.max(0, 6 - x) + Math.max(0, x + p.w + 6 - width) + Math.max(0, 6 - y) + Math.max(0, y + LABEL_H + 6 - height));
        for (const b of boxes) if (x < b[2] + 3 && x + p.w > b[0] - 3 && y < b[3] + 3 && y + LABEL_H > b[1] - 3) cost += 400;
        if (r > 0) {
          // 引線不要穿過別的圖示
          const end = { x: Math.max(x + 8, Math.min(x + p.w - 8, p.x)), y: y + LABEL_H / 2 };
          for (const q of pts) if (q !== p && distanceToSegment(q, p, end) < PIN + 3) cost += 200;
        }
        if (cost < best.cost) best = { x, y, r, cost };
      }
    }
    boxes.push([best.x, best.y, best.x + p.w, best.y + LABEL_H]);
    const o = input[index];
    return { dx: p.x - o.x, dy: p.y - o.y, lx: best.x - o.x, ly: best.y - o.y, leader: best.r > 0 };
  });
}
