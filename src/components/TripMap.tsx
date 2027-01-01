"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { BedDouble, Camera, Car, Check, KeyRound, LocateFixed, Minus, PlaneLanding, PlaneTakeoff, Plus, ShoppingBag, Utensils, type LucideIcon } from "lucide-react";
import type { Map as MapLibre } from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  boundsOf, dayStops, fitProjection, focusPoints, LABEL_H, mergeStops, PIN, placeLabels,
  type Bounds, type MapNode, type Placement, type Point, type StopIcon,
} from "@/lib/day-map";
import type { MapMode, PickPin } from "@/lib/pick";
import { dayColor } from "@/lib/day-color";
import { mapStyle } from "@/lib/map-style";
import type { DaySchedule } from "@/lib/scheduler";
import { fmtDate } from "@/lib/time";
import type { LatLng } from "@/types";
import { IconButton } from "./ui";

const ICONS: Record<StopIcon, LucideIcon> = {
  restaurant: Utensils, attraction: Camera, shopping: ShoppingBag, hotel: BedDouble,
  "flight-arrive": PlaneLanding, "flight-depart": PlaneTakeoff, "car-pickup": KeyRound, "car-return": Car,
};

let ruler: CanvasRenderingContext2D | null = null;
function textWidth(text: string): number {
  ruler ??= document.createElement("canvas").getContext("2d");
  if (!ruler) return text.length * 14;
  ruler.font = `700 14px ${getComputedStyle(document.body).fontFamily}`;
  return Math.ceil(ruler.measureText(text).width);
}
function shorten(text: string, max: number): string {
  if (textWidth(text) <= max) return text;
  const chars = [...text];
  while (chars.length > 1 && textWidth(`${chars.join("")}…`) > max) chars.pop();
  return `${chars.join("").trimEnd()}…`;
}

const darkQuery = "(prefers-color-scheme: dark)";
const subscribeDark = (cb: () => void) => {
  const m = matchMedia(darkQuery);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
const useDark = () => useSyncExternalStore(subscribeDark, () => matchMedia(darkQuery).matches, () => false);

interface Pin {
  key: string;
  location: LatLng;
  color: string;
  icon: StopIcon | null;
  number: string;
  time: string;
  name: string;
  label: boolean;
  target: { stops?: string[]; date?: string };
}
interface Route {
  color: string;
  points: LatLng[];
  arrows: boolean;
}

function oneDay(day: DaySchedule, color: string): { pins: Pin[]; routes: Route[] } {
  const { nodes, path } = mergeStops(dayStops(day).stops);
  return {
    pins: nodes.map((n: MapNode) => ({ ...n, color, label: true, target: { stops: n.stopIds } })),
    routes: [{ color, arrows: true, points: path.map((i) => nodes[i].location) }],
  };
}

/** 飯店、租車、機場在總覽也畫出圖示，其他站只畫小點 */
const FIXED = /^(hotel|car|flight)/;

/** 全部日期：每天一個顏色，只在離中心最遠的那站標日期，避免字擠成一團 */
function allDays(days: DaySchedule[]): { pins: Pin[]; routes: Route[] } {
  const merged = days.map((d) => mergeStops(dayStops(d).stops));
  const every = merged.flatMap((m) => m.nodes.map((n) => n.location));
  const mid = { lat: every.reduce((s, p) => s + p.lat, 0) / every.length, lng: every.reduce((s, p) => s + p.lng, 0) / every.length };
  const far = (p: LatLng) => Math.hypot(p.lat - mid.lat, p.lng - mid.lng);
  return {
    pins: merged.flatMap(({ nodes }, i) => {
      const spots = nodes.filter((n) => !FIXED.test(n.icon));
      const tag = (spots.length ? spots : nodes).reduce<MapNode | null>((a, b) => (!a || far(b.location) > far(a.location) ? b : a), null);
      return nodes.map((n) => ({
        key: `${days[i].date}-${n.key}`, location: n.location, color: dayColor(i), icon: FIXED.test(n.icon) ? n.icon : null, number: "",
        time: fmtDate(days[i].date), name: "", label: n === tag, target: { date: days[i].date },
      }));
    }),
    routes: merged.map(({ nodes, path }, i) => ({ color: dayColor(i), arrows: false, points: path.map((k) => nodes[k].location) })),
  };
}

/** 挑地點：每個地點一個圖示，已排的用那天的顏色和編號，還沒排的是灰色 */
function allPlaces(places: PickPin[]): { pins: Pin[]; routes: Route[] } {
  return {
    routes: [],
    pins: places.flatMap((p) => (p.location ? [{
      key: p.id, location: p.location, color: p.color, icon: p.icon, number: p.number, time: "", name: p.name, label: true, target: p.fixed ? {} : { stops: [p.id] },
    }] : [])),
  };
}

function legPath(a: Point, b: Point) {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const [cx, cy] = [(a.x + b.x) / 2 - dy * 0.14, (a.y + b.y) / 2 + dx * 0.14];
  return {
    d: `M${a.x},${a.y}Q${cx},${cy} ${b.x},${b.y}`,
    mid: { x: (a.x + 2 * cx + b.x) / 4, y: (a.y + 2 * cy + b.y) / 4 },
    angle: (Math.atan2(dy, dx) * 180) / Math.PI,
    length: Math.hypot(dx, dy),
  };
}

interface TripMapProps {
  day: DaySchedule;
  days: DaySchedule[];
  active: string | null;
  /** 挑地點用：全部地點，不分有沒有排進行程 */
  places: PickPin[];
  selected: string[];
  picking: boolean;
  mode: MapMode;
  onMode: (mode: MapMode) => void;
  onToggle: (id: string) => void;
  className?: string;
  onPickStop: (id: string) => void;
  onPickDay: (date: string) => void;
}

export function TripMap({ day, days, active, places, selected, picking, mode, onMode, onToggle, className = "", onPickStop, onPickDay }: TripMapProps) {
  const [open, setOpen] = useState(true);
  const index = days.findIndex((d) => d.date === day.date);
  const { pins, routes } = useMemo(
    () => (mode === "pick" ? allPlaces(places) : mode === "all" ? allDays(days) : oneDay(day, dayColor(index))),
    [mode, places, days, day, index],
  );
  const missing = useMemo(
    () => (mode === "pick" ? places.filter((p) => !p.location).length : (mode === "all" ? days : [day]).reduce((n, d) => n + dayStops(d).missing, 0)),
    [mode, places, days, day],
  );
  const marked = useMemo(() => (mode === "pick" ? selected : mode === "day" && active ? [active] : []), [mode, selected, active]);
  const tabs: [MapMode, string][] = [...(picking ? [["pick", "挑地點"] as [MapMode, string]] : []), ["day", fmtDate(day.date)], ["all", "全部路線"]];
  const tab = (on: boolean) => `min-h-9 rounded px-2 text-sm font-bold whitespace-nowrap sm:px-3 ${on ? "bg-accent text-on-accent" : "text-muted"}`;

  return (
    <section aria-label="行程地圖" className={`relative overflow-hidden rounded-lg bg-surface shadow ${open ? "h-[38dvh]" : "h-12"} lg:h-[calc(100dvh-10rem)] ${className}`}>
      <div className={open ? "" : "max-lg:invisible"}>
      {pins.length ? (
        <MapCanvas pins={pins} routes={routes} marked={marked} overview={mode !== "day"} picking={mode === "pick"} title={mode === "pick" ? "全部地點" : mode === "all" ? "全部日期的路線" : `${fmtDate(day.date)} 的路線`}
          onPick={(t) => {
            if (mode === "pick") t.stops?.forEach(onToggle);
            else if (t.date) {
              onPickDay(t.date);
              onMode("day");
            } else if (t.stops) onPickStop(t.stops.find((id) => id !== active) ?? t.stops[0]);
          }} />
      ) : (
        <p className="px-4 pt-16 text-muted">{mode === "pick" ? "加入有座標的地點後，這裡會標出來。" : "排好有座標的地點後，這裡會畫出路線。"}</p>
      )}
      </div>
      <div className="absolute top-1.5 left-1.5 flex gap-1 rounded-md bg-surface p-0.5 shadow">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={mode === id} onClick={() => onMode(id)} className={tab(mode === id)}>{label}</button>
        ))}
      </div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="absolute top-1.5 right-1.5 min-h-10 rounded-md bg-surface px-3 text-sm font-bold text-muted shadow lg:hidden">
        {open ? "收起" : "打開地圖"}
      </button>
      {open && (
        <p className="absolute bottom-0 left-0 max-w-[80%] rounded-tr bg-surface/90 px-1.5 py-0.5 text-[11px] text-muted">
          {missing > 0 && `${missing} 站沒有座標，沒畫出來。`}
          <a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a>{" "}
          <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a>{" "}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
        </p>
      )}
    </section>
  );
}

function MapCanvas({ pins, routes, marked, overview, picking, title, onPick }: { pins: Pin[]; routes: Route[]; marked: string[]; overview: boolean; picking: boolean; title: string; onPick: (t: Pin["target"]) => void }) {
  const frame = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  /** 底圖目前的投影；null 代表底圖還沒好，用內建投影先畫路線 */
  const [view, setView] = useState<{ project: (p: LatLng) => Point; settled: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const dark = useDark();

  // 只有站點位置真的變了才重新對準，改停留時間之類的不會打斷使用者縮放
  const spot = pins.map((p) => `${p.location.lat},${p.location.lng}`).join("|");
  const { bounds, whole } = useMemo((): { bounds: Bounds; whole: Bounds } => {
    const points = spot.split("|").map((s) => { const [lat, lng] = s.split(",").map(Number); return { lat, lng }; });
    return { bounds: boundsOf(overview ? points : focusPoints(points)), whole: boundsOf(points) };
  }, [spot, overview]);
  /** 地圖很小時（手機）只標目前這站的名字，其他只留編號 */
  const compact = (!overview || picking) && size !== null && size.h < 420;
  const isActive = (p: Pin) => p.target.stops?.some((id) => marked.includes(id)) ?? false;
  const pad = size ? Math.min(110, size.w * 0.2) : 60;

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = useCallback(
    (m: MapLibre, animate: boolean, area: Bounds = bounds) => {
      const { clientWidth: width, clientHeight: height } = m.getContainer();
      if (height < 120) return; // 收起來了
      const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
      m.fitBounds(area, { padding: { top: 72, bottom: height < 420 ? 48 : 64, left: Math.min(110, width * 0.14), right: Math.min(130, width * 0.18) }, maxZoom: 15, animate: animate && !reduce, duration: 500 });
    },
    [bounds],
  );
  const fitRef = useRef(fit);
  useEffect(() => {
    fitRef.current = fit;
    if (map.current) fit(map.current, true);
  }, [fit]);

  useEffect(() => {
    let gone = false;
    let made: MapLibre | null = null;
    import("maplibre-gl")
      .then((lib) => {
        if (gone || !holder.current) return;
        lib.setWorkerUrl(new URL(`${process.env.NEXT_PUBLIC_BASE_PATH}/maplibre-gl-worker.mjs`, location.origin).href);
        const m = new lib.Map({
          container: holder.current,
          style: mapStyle(dark),
          attributionControl: false, // 出處寫在地圖下方
          cooperativeGestures: true, // 手機單指滑動是捲頁面，不會卡在地圖上
          dragRotate: false,
          pitchWithRotate: false,
          localIdeographFontFamily: '"Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif',
          locale: {
            "CooperativeGesturesHandler.WindowsHelpText": "按住 Ctrl 再滾動滑鼠，可以縮放地圖",
            "CooperativeGesturesHandler.MacHelpText": "按住 ⌘ 再滾動，可以縮放地圖",
            "CooperativeGesturesHandler.MobileHelpText": "用兩指移動地圖",
          },
        });
        made = m;
        map.current = m;
        m.touchZoomRotate.disableRotation();
        fitRef.current(m, false);
        const project = (p: LatLng) => {
          const { x, y } = m.project([p.lng, p.lat]);
          return { x, y };
        };
        let settled = 0;
        const update = (done: boolean) => {
          if (done) settled++;
          setView({ project: (p) => project(p), settled });
        };
        m.on("move", () => update(false));
        m.on("moveend", () => update(true));
        m.on("resize", () => fitRef.current(m, false));
        m.once("load", () => { setFailed(false); update(true); });
        m.on("error", () => { if (!m.isStyleLoaded()) setFailed(true); });
        update(true);
      })
      .catch(() => setFailed(true)); // 沒有 WebGL：只畫路線
    return () => {
      gone = true;
      made?.remove();
      map.current = null;
      setView(null);
    };
  }, [dark]);

  // 讀到的站在畫面外才移動地圖，平常不動，免得捲清單時地圖一直跳
  const activeAt = picking ? undefined : pins.find(isActive)?.location;
  const [lat, lng] = [activeAt?.lat, activeAt?.lng];
  useEffect(() => {
    const m = map.current;
    if (!m || lat === undefined || lng === undefined) return;
    const { x, y } = m.project([lng, lat]);
    const { clientWidth: w, clientHeight: h } = m.getContainer();
    if (x < 24 || y < 56 || x > w - 24 || y > h - 24) {
      m.panTo([lng, lat], { animate: !matchMedia("(prefers-reduced-motion: reduce)").matches, duration: 400 });
    }
  }, [lat, lng]);

  const shapes = useMemo(() => {
    if (!size) return null;
    const max = Math.min(190, size.w * 0.3);
    return pins.map((p) => {
      const name = p.name ? shorten(p.name.replace(/(.)（[^（）]*）$/, "$1"), max) : ""; // 括號裡的特色留給清單
      const timeW = p.time ? textWidth(p.time) + 14 : 0;
      return { name, timeW, w: timeW + (name ? textWidth(name) + 14 : 0) };
    });
  }, [pins, size]);

  const project = useMemo(() => view?.project ?? (size ? fitProjection(bounds, size.w, size.h, pad) : null), [view, size, bounds, pad]);
  // 拖動時標籤跟著圖示走，停下來才重新安排位置
  const settled = view?.settled ?? -1;
  const [placed, setPlaced] = useState<{ sig: string; list: Placement[] } | null>(null);
  const sig = `${settled}|${size?.w}x${size?.h}|${pins.map((p) => p.key + p.time + p.name).join()}|${spot}|${compact || picking ? marked.join() : ""}`;
  let placements = placed?.list ?? [];
  if (project && size && shapes && placed?.sig !== sig) {
    const visible = (p: Point) => p.x > 0 && p.y > 0 && p.x < size.w && p.y < size.h;
    const labelled = pins.flatMap((p, i) => (p.label && (!compact || isActive(p)) && visible(project(p.location)) ? [i] : []));
    const controls = [[size.w - 56, size.h - 136, size.w, size.h], [0, 0, picking ? 290 : 220, 52]];
    const spots = placeLabels(labelled.map((i) => ({ ...project(pins[i].location), w: shapes[i].w })), size.w, size.h, controls);
    placements = pins.map((_, i) => spots[labelled.indexOf(i)] ?? { dx: 0, dy: 0, lx: NaN, ly: 0, leader: false });
    if (picking) {
      // 全部地點攤開時放不下所有店名：勾選的優先，會疊到的先不寫，放大後再出現
      const kept: number[][] = [];
      const rank = (i: number) => (isActive(pins[i]) ? 0 : pins[i].target.stops ? 1 : 2);
      for (const i of [...labelled].sort((a, b) => rank(a) - rank(b))) {
        const o = project(pins[i].location);
        const [x, y] = [o.x + placements[i].lx, o.y + placements[i].ly];
        const box = [x, y, x + shapes[i].w, y + LABEL_H];
        if (kept.some((k) => box[0] < k[2] && k[0] < box[2] && box[1] < k[3] && k[1] < box[3])) placements[i] = { ...placements[i], lx: NaN };
        else kept.push(box);
      }
    }
    setPlaced({ sig, list: placements });
  }

  const at = (i: number): Point => {
    const p = project!(pins[i].location);
    return { x: p.x + (placements[i]?.dx ?? 0), y: p.y + (placements[i]?.dy ?? 0) };
  };
  const shown = (i: number) => pins[i].label && Number.isFinite(placements[i]?.lx);
  // 目前這站畫在最上層
  const order = pins.map((_, i) => i).sort((a, b) => Number(isActive(pins[a])) - Number(isActive(pins[b])));
  const findPin = (l: LatLng, color: string) => pins.findIndex((p) => p.location === l && p.color === color);

  return (
    <div ref={frame} className="absolute inset-0 bg-[var(--sea)]">
      <div ref={holder} aria-hidden className="!absolute inset-0" />
      {project && size && shapes && (
        <svg role="group" aria-label={title} width={size.w} height={size.h} className="pointer-events-none absolute inset-0 overflow-hidden">
          {routes.flatMap((r, ri) =>
            r.points.slice(1).map((to, k) => {
              const leg = legPath(at(findPin(r.points[k], r.color)), at(findPin(to, r.color)));
              const width = r.arrows ? 5 : 3.5;
              return (
                <g key={`${ri}-${k}`}>
                  <path d={leg.d} fill="none" stroke="var(--surface)" strokeWidth={width + 4} strokeLinecap="round" />
                  <path d={leg.d} fill="none" stroke={r.color} strokeWidth={width} strokeLinecap="round" />
                  {r.arrows && leg.length > 62 && (
                    <path d="M-8,-9L10,0L-8,9Z" transform={`translate(${leg.mid.x} ${leg.mid.y}) rotate(${leg.angle})`} fill={r.color} stroke="var(--surface)" strokeWidth={2} />
                  )}
                </g>
              );
            }),
          )}
          {pins.map((p, i) => {
            if (!shown(i) || !placements[i].leader) return null;
            const c = at(i);
            const o = project(p.location);
            const x = o.x + placements[i].lx;
            return <path key={p.key} d={`M${c.x},${c.y}L${Math.max(x + 8, Math.min(x + shapes[i].w - 8, c.x))},${o.y + placements[i].ly + LABEL_H / 2}`} stroke="var(--ink)" strokeWidth={2} />;
          })}
          {order.map((i) => {
            const p = pins[i];
            const c = at(i);
            const o = project(p.location);
            const on = isActive(p);
            const Icon = p.icon && !p.number ? ICONS[p.icon] : null;
            const r = p.icon ? (on ? PIN + 5 : PIN) : 6;
            const [x, y] = [o.x + placements[i].lx, o.y + placements[i].ly];
            const s = shapes[i];
            return (
              <g key={p.key} className={p.target.stops || p.target.date ? "pointer-events-auto cursor-pointer" : ""} onClick={() => onPick(p.target)}>
                <title>{`${p.time} ${p.name}`.trim()}</title>
                {on && <circle cx={c.x} cy={c.y} r={r + 7} fill={p.color} opacity={0.3} />}
                <circle cx={c.x} cy={c.y} r={r} fill={p.color} stroke="var(--surface)" strokeWidth={p.icon ? 3 : 2} />
                {Icon && !(picking && on) && <Icon x={c.x - 9} y={c.y - 9} size={18} color="var(--surface)" aria-hidden />}
                {picking && on && <Check x={c.x - 11} y={c.y - 11} size={22} strokeWidth={3.5} color="var(--surface)" aria-hidden />}
                {p.number && !(picking && on) && (
                  <text x={c.x} y={c.y + 5} textAnchor="middle" fontSize={p.number.length > 2 ? 12 : 15} fontWeight={700} fill="var(--surface)">{p.number}</text>
                )}
                {shown(i) && (
                  <>
                    <rect x={x} y={y} width={s.w} height={LABEL_H} rx={6} fill={on ? p.color : "var(--surface)"} stroke={p.color} strokeWidth={2} />
                    {s.timeW > 0 && !on && <rect x={x} y={y} width={s.timeW} height={LABEL_H} rx={6} fill={p.color} />}
                    <text x={x + 7} y={y + 19} fontSize={14} fontWeight={700} fill="var(--surface)">{p.time}</text>
                    <text x={x + s.timeW + 7} y={y + 19} fontSize={14} fontWeight={700} fill={on ? "var(--surface)" : "var(--ink)"}>{s.name}</text>
                  </>
                )}
              </g>
            );
          })}
        </svg>
      )}
      {view && !failed && (
        <div className="absolute right-2 bottom-2 flex flex-col rounded-md bg-surface shadow">
          {(!compact || picking) && <IconButton label="放大地圖" onClick={() => map.current?.zoomIn()}><Plus size={18} /></IconButton>}
          {(!compact || picking) && <IconButton label="縮小地圖" onClick={() => map.current?.zoomOut()}><Minus size={18} /></IconButton>}
          <IconButton label={picking ? "顯示全部地點" : "顯示整條路線"} onClick={() => map.current && fit(map.current, true, whole)}><LocateFixed size={18} /></IconButton>
        </div>
      )}
      {failed && <p className="absolute bottom-7 left-2 rounded bg-surface px-2 py-1 text-xs text-muted">底圖載入失敗，先顯示路線</p>}
    </div>
  );
}
