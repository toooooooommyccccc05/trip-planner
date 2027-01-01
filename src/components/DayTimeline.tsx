"use client";

import {
  closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowDown, ArrowUp, BedDouble, Car, CarTaxiFront, ChevronDown, Clock, GripVertical, KeyRound, Pencil, PlaneLanding, PlaneTakeoff, RefreshCw, Route, TrainFront, Wand2,
} from "lucide-react";
import { useId, type ReactNode } from "react";
import { arrangeInto, currentLookup, movePlace, recheckPlace, removePlace, reorderDay, setConfirmed } from "@/lib/actions";
import { describeDay } from "@/lib/hours";
import { dayRouteUrls, mapsSearchUrl, navigateUrl, searchName, socialUrl } from "@/lib/links";
import { suggestDays, type DaySchedule, type EventItem, type Leg, type PlaceItem, type ScheduleItem } from "@/lib/scheduler";
import { placeStatus } from "@/lib/status";
import { useApp } from "@/lib/store";
import { diffDays, fmt, fmtDate, fmtDuration, todayIn } from "@/lib/time";
import type { DateStr, HotelAnchor, Place, Trip } from "@/types";
import { dayColor } from "@/lib/day-color";
import { DateSelect } from "./DateSelect";
import { Button, DeleteButton, IconButton, LightChip } from "./ui";

const LEG_ICON = { drive: Car, taxi: CarTaxiFront, transit: TrainFront };
const LEG_NAME = { drive: "開車", taxi: "計程車", transit: "大眾運輸" };
const LEG_SOURCE = { google: "Google", osrm: "OSRM", estimate: "估算", unknown: "假設" };
const WAIT_TEXT = { open: "等開門", slot: "等用餐時段", booking: "等訂位時間", event: "空檔" };

/** 目前讀到的站：清單與地圖互相標示 */
interface Sync {
  active: string | null;
  setActive: (id: string | null) => void;
}
const syncProps = (id: string, sync: Sync) => ({
  "data-stop": id,
  onPointerEnter: (e: { pointerType: string }) => e.pointerType === "mouse" && sync.setActive(id),
  onFocusCapture: () => sync.setActive(id),
});
const STOP = "scroll-mt-[calc(38dvh+1rem)] lg:scroll-mt-4";
const ring = (on: boolean) => (on ? "ring-2 ring-accent" : "");

const GRID = "grid grid-cols-[3.25rem_1.5rem_minmax(0,1fr)] sm:grid-cols-[4rem_2rem_minmax(0,1fr)] gap-x-2";

function Row({ time, marker, children, line = true }: { time?: ReactNode; marker?: ReactNode; children: ReactNode; line?: boolean }) {
  return (
    <div className={GRID}>
      <div className="pt-2.5 text-right tabular-nums">{time}</div>
      <div className="relative flex justify-center">
        {line && <span aria-hidden className="absolute inset-y-0 w-0.5 bg-rule" />}
        {marker && <span className="relative z-10 mt-2 h-fit bg-surface py-1">{marker}</span>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function Time({ children }: { children: string }) {
  const nextDay = children.startsWith("隔天 ");
  return (
    <span className="text-base leading-6 font-bold sm:text-lg">
      {nextDay && <span className="block text-xs text-muted">隔天</span>}
      {children.replace("隔天 ", "")}
    </span>
  );
}

function LegRow({ leg, wait, waitReason }: { leg: Leg | null; wait: number; waitReason?: ScheduleItem["waitReason"] }) {
  if (!leg && !wait) return null;
  const Icon = leg ? LEG_ICON[leg.mode] : Clock;
  return (
    <Row>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5 text-xs text-muted">
        {leg && (
          <span className="inline-flex items-center gap-1.5">
            <Icon size={14} aria-hidden />
            {LEG_NAME[leg.mode]} {fmtDuration(leg.minutes)}
            {leg.km > 0 && `，${leg.km.toFixed(leg.km < 10 ? 1 : 0)} 公里`}（{LEG_SOURCE[leg.source]}）
          </span>
        )}
        {wait > 0 && waitReason && (
          <span className="inline-flex items-center gap-1.5">
            <Clock size={14} aria-hidden />
            {WAIT_TEXT[waitReason]} {fmtDuration(wait)}
          </span>
        )}
      </div>
    </Row>
  );
}

export const EVENT_ICON = { "flight-arrive": PlaneLanding, "flight-depart": PlaneTakeoff, "car-pickup": KeyRound, "car-return": Car };

export function eventText({ event, start }: EventItem): string {
  const { anchor } = event;
  if (event.kind === "flight-arrive") return `${anchor.time} 落地，預留 ${fmtDuration(event.dwell)}入境`;
  if (event.kind === "flight-depart") return `${anchor.time} 起飛，${fmt(event.start)} 前到機場`;
  if (event.kind === "car-pickup") return `取車，辦手續 ${fmtDuration(event.dwell)}`;
  return `還車，最晚 ${fmt(event.start)}${start < event.start ? `，提早 ${fmtDuration(event.start - start)}` : ""}`;
}

function EventStop({ item, sync }: { item: EventItem; sync: Sync }) {
  const { setNodeRef, transform, transition } = useSortable({ id: item.id, disabled: { draggable: true } });
  const Icon = EVENT_ICON[item.event.kind];
  return (
    <li {...syncProps(item.id, sync)} ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={STOP}>
      <LegRow leg={item.leg} wait={item.wait} waitReason={item.waitReason} />
      <Row time={<Time>{fmt(item.start)}</Time>} marker={<Icon size={20} className="text-accent" aria-hidden />}>
        <div className={`rounded-md border-l-4 border-accent bg-sunken px-3 py-2 ${ring(sync.active === item.id)}`}>
          <p className="font-bold">{item.event.label || "（未命名）"}</p>
          <p className="text-sm text-muted">{eventText(item)}</p>
          {item.event.note && <p className="text-sm text-muted">{item.event.note}</p>}
          {item.issues.map((i) => (
            <p key={i.code} className={`mt-1 text-sm font-bold ${i.level === "red" ? "text-bad" : "text-warn"}`}>{i.text}</p>
          ))}
        </div>
      </Row>
    </li>
  );
}

function HotelRow({ id, sync, hotel, time, text, issues = [] }: { id: string; sync: Sync; hotel: HotelAnchor; time: string; text: string; issues?: { level: string; text: string }[] }) {
  return (
    <div {...syncProps(id, sync)} className={STOP}>
    <Row time={<Time>{time}</Time>} marker={<BedDouble size={20} className="text-accent" aria-hidden />}>
      <div className={`rounded-md border-l-4 border-accent bg-sunken px-3 py-2 ${ring(sync.active === id)}`}>
        <p className="font-bold">{hotel.label || "住宿"}</p>
        <p className="text-sm text-muted">{text}</p>
        {issues.map((i) => (
          <p key={i.text} className={`mt-1 text-sm font-bold ${i.level === "red" ? "text-bad" : "text-warn"}`}>{i.text}</p>
        ))}
      </div>
    </Row>
    </div>
  );
}

export function PlaceLinks({ place, mode }: { place: Place; mode?: Trip["mode"] }) {
  const cls = "inline-flex min-h-10 items-center rounded px-1.5 text-sm font-bold text-accent sm:px-2 underline-offset-4 hover:underline";
  const own = place.url && !/instagram\.com|facebook\.com|google\.[a-z.]+\/maps|maps\.app/.test(place.url);
  return (
    <span className="-ml-1.5 inline-flex flex-wrap sm:-ml-2">
      <a className={cls} href={mapsSearchUrl(place)} target="_blank" rel="noreferrer">Google Maps</a>
      <a className={cls} href={socialUrl("instagram.com", place)} target="_blank" rel="noreferrer">IG</a>
      <a className={cls} href={socialUrl("facebook.com", place)} target="_blank" rel="noreferrer">FB</a>
      {own && <a className={cls} href={place.url} target="_blank" rel="noreferrer">網站</a>}
      {mode && (
        <a className={cls} href={navigateUrl(searchName(place), place.city, place.location, mode, place.googlePlaceId)} target="_blank" rel="noreferrer">導航</a>
      )}
    </span>
  );
}

const CATEGORY = { restaurant: "餐廳", attraction: "景點", shopping: "購物" };

interface StopProps {
  item: PlaceItem;
  day: DaySchedule;
  days: DaySchedule[];
  index: number;
  color: string;
  sync: Sync;
  onMove: (from: number, to: number) => void;
  onEdit: (id: string) => void;
}

function PlaceStop({ item, day, days, index, color, sync, onMove, onEdit }: StopProps) {
  const { trip, busy } = useApp();
  const checkboxId = useId();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  const { place } = item;
  const status = placeStatus(item, day.date, trip);
  const suggestions = status.light === "red" ? suggestDays(trip, place, days, currentLookup(trip)).filter((s) => s.fits && s.date !== day.date) : [];
  const { closure } = status;

  return (
    <li {...syncProps(item.id, sync)} ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={`${STOP} ${isDragging ? "relative z-20 opacity-80" : ""}`}>
      <LegRow leg={item.leg} wait={item.wait} waitReason={item.waitReason} />
      <Row time={<Time>{fmt(item.start)}</Time>} marker={<span className="flex size-7 items-center justify-center rounded-full text-sm font-bold text-surface" style={{ background: color }}>{index}</span>}>
        <article className={`rounded-md border border-rule bg-surface ${ring(sync.active === item.id)}`}>
          <div className="flex items-start gap-1 pt-1 pr-1 pl-3">
            <div className="min-w-0 flex-1 pt-1.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h3 className="font-bold break-words">{place.name}</h3>
                <LightChip light={status.light} />
              </div>
            </div>
            <div className="flex shrink-0">
              <button
                ref={setActivatorNodeRef}
                {...attributes}
                {...listeners}
                aria-label={`拖曳調整 ${place.name} 的順序`}
                className="hidden size-10 touch-none cursor-grab items-center justify-center rounded-md text-muted hover:bg-sunken sm:inline-flex"
              >
                <GripVertical size={18} />
              </button>
              <IconButton label={`${place.name} 往前移`} disabled={!canMove(day, item.id, -1)} onClick={() => onMove(pos(day, item.id), pos(day, item.id) - 1)}><ArrowUp size={18} /></IconButton>
              <IconButton label={`${place.name} 往後移`} disabled={!canMove(day, item.id, 1)} onClick={() => onMove(pos(day, item.id), pos(day, item.id) + 1)}><ArrowDown size={18} /></IconButton>
            </div>
          </div>

          <div className="space-y-1.5 px-3 pb-2 text-sm">
            <div>
              {place.originalName && <p className="text-muted">{place.originalName}</p>}
            <p className="text-muted">
              待 {fmtDuration(place.stayMin)}，{fmt(item.end)} 離開。{CATEGORY[place.category]}
              {place.city && `，${place.city}`}
              {place.reservedTime && place.fixedDate === day.date && `，已訂位 ${place.reservedTime}`}
            </p>
            <p className="text-muted">
              營業 {describeDay(place.hours, day.date)}
              {place.hours?.source === "assumed" && "（假設）"}
              {place.hours?.source === "mock" && "（示範資料）"}
              {place.lastOrderMin ? `，打烊前 ${place.lastOrderMin} 分停止點餐` : ""}
            </p>
            </div>
            <ul>
              {status.reasons.map((r) => (
                <li key={r} className={status.light === "red" ? "text-bad" : status.light === "yellow" ? "text-warn" : "text-ok"}>{r}</li>
              ))}
            </ul>
            {suggestions.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span>可以改排：</span>
                {suggestions.map((s) => <Button key={s.date} onClick={() => movePlace(place, s.date)}>{fmtDate(s.date)}</Button>)}
              </div>
            )}
            {status.light === "red" && suggestions.length === 0 && <p>其他天都排不下，可以縮短停留時間，或把別的地點移走。</p>}
            <div className="flex flex-wrap items-center gap-x-4">
              <label htmlFor={checkboxId} className="inline-flex min-h-10 cursor-pointer items-center gap-2 font-bold">
                <input
                  id={checkboxId}
                  type="checkbox"
                  className="size-5 accent-accent"
                  checked={status.confirmed}
                  onChange={(e) => setConfirmed(place.id, day.date, e.target.checked)}
                />
                我已確認當天有營業
              </label>
              <PlaceLinks place={place} mode={trip.mode} />
            </div>
            <details className="group border-t border-rule">
              <summary className="flex min-h-10 cursor-pointer items-center gap-1 text-muted hover:text-ink">
                <ChevronDown size={16} aria-hidden className="transition-transform group-open:rotate-180" />
                {place.note ? <span className="min-w-0 truncate">備註：{place.note}</span> : "編輯、重查"}
              </summary>
              <div className="space-y-2 pb-1">
                {closure && closure.origin === "gemini" && <ClosureDetail closure={closure} date={day.date} trip={trip} />}
                {place.note && <p className="text-muted">備註：{place.note}</p>}
                <div className="flex flex-wrap items-center gap-1">
                  <button type="button" className="inline-flex min-h-10 items-center gap-1.5 rounded px-2 text-muted hover:text-ink" onClick={() => onEdit(place.id)}>
                    <Pencil size={15} className="hidden sm:block" aria-hidden /> 編輯
                  </button>
                  <button type="button" disabled={busy !== null} className="inline-flex min-h-10 items-center gap-1.5 rounded px-2 text-muted hover:text-ink disabled:opacity-50" title="不用快取，重新查這一站" onClick={() => recheckPlace(place, day.date)}>
                    <RefreshCw size={15} className="hidden sm:block" aria-hidden /> 重查
                  </button>
                </div>
              </div>
            </details>
            <div className="flex items-center justify-between gap-2">
              <DateSelect place={place} value={day.date} dates={days.map((d) => d.date)} />
              <DeleteButton name={place.name} onClick={() => removePlace(place)} className="-mr-2" />
            </div>
          </div>
        </article>
      </Row>
    </li>
  );
}

function ClosureDetail({ closure, date, trip }: { closure: NonNullable<ReturnType<typeof placeStatus>["closure"]>; date: DateStr; trip: Trip }) {
  const checked = todayIn(trip.timezone, new Date(closure.checkedAt));
  const early = diffDays(checked, date) > 3;
  const confidence = { high: "高", medium: "中", low: "低" }[closure.confidence];
  return (
    <details className="rounded bg-sunken px-3 py-1.5">
      <summary className="cursor-pointer text-muted">AI 查詢結果，可信度{confidence}，{fmtDate(checked)} 查</summary>
      <p className="mt-1">{closure.summary}</p>
      {closure.sources.length > 0 && (
        <ul className="mt-1 flex flex-wrap gap-x-3">
          {closure.sources.map((s) => (
            <li key={s.url}><a className="font-bold text-accent hover:underline" href={s.url} target="_blank" rel="noreferrer">{s.title}</a></li>
          ))}
        </ul>
      )}
      {closure.queries && closure.queries.length > 0 && (
        <p className="mt-1 text-xs text-muted">
          Google 搜尋：
          {closure.queries.map((q) => (
            <a key={q} className="mr-2 underline" href={`https://www.google.com/search?${new URLSearchParams({ q })}`} target="_blank" rel="noreferrer">{q}</a>
          ))}
        </p>
      )}
      {early && <p className="mt-1 text-xs text-muted">離造訪日還很久，店家可能還沒公告。出發前 3 天請再查一次。</p>}
    </details>
  );
}

const pos = (day: DaySchedule, id: string) => day.items.findIndex((i) => i.id === id);
const canMove = (day: DaySchedule, id: string, step: number) => {
  const to = pos(day, id) + step;
  return to >= 0 && to < day.items.length;
};

export function DayTimeline({ day, days, sync, onEdit }: { day: DaySchedule; days: DaySchedule[]; sync: Sync; onEdit: (id: string) => void }) {
  const { trip, busy } = useApp();
  const dndId = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = day.items.map((i) => i.id);
  const move = (from: number, to: number) => reorderDay(day.date, arrayMove(ids, from, to));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) move(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
  };
  const routes = dayRouteUrls(day, trip.mode);
  const { startHotel, endHotel } = day.context;
  const placeOrder = day.items.filter((i) => i.type === "place").map((i) => i.id);

  return (
    <section aria-label={`${fmtDate(day.date)} 的行程`} className="rounded-lg bg-surface p-3 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold">{fmtDate(day.date)}</h2>
          <p className="text-sm text-muted">車程 {fmtDuration(day.travelMin)}，{placeOrder.length} 個地點</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {placeOrder.length > 1 && (
            <Button disabled={busy !== null} onClick={() => arrangeInto(day.date)} title="依營業時間和遠近，重排這一天的順序"><Wand2 size={16} aria-hidden />排順序</Button>
          )}
          {routes.map((url, i) => (
            <a key={url} href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-rule px-3 text-sm font-bold text-accent hover:border-accent">
              <Route size={16} aria-hidden /> Google Maps 路線{routes.length > 1 ? ` ${i + 1}/${routes.length}` : ""}
            </a>
          ))}
        </div>
      </div>

      {startHotel && (
        <HotelRow
          id="hotel-start"
          sync={sync}
          hotel={startHotel}
          time={day.leaveHotelAt === null ? "—" : fmt(day.leaveHotelAt)}
          text={startHotel.checkOutDate === day.date ? `退房出發，最晚 ${startHotel.checkOutTime}` : "從飯店出發"}
        />
      )}
      {day.items.length === 0 ? (
        <Row><p className="py-6 text-muted">這天還沒有安排。可以按上面的「自動排程」，或從「待安排」把地點移過來。</p></Row>
      ) : (
        <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <ol>
              {day.items.map((item) =>
                item.type === "event" ? (
                  <EventStop key={item.id} item={item} sync={sync} />
                ) : (
                  <PlaceStop key={item.id} item={item} day={day} days={days} index={placeOrder.indexOf(item.id) + 1} color={dayColor(days.indexOf(day))} sync={sync} onMove={move} onEdit={onEdit} />
                ),
              )}
            </ol>
          </SortableContext>
        </DndContext>
      )}
      {day.hotelArrival ? (
        <>
          <LegRow leg={day.hotelArrival.leg} wait={0} />
          <HotelRow
            id="hotel-end"
            sync={sync}
            hotel={day.hotelArrival.hotel}
            time={fmt(day.hotelArrival.arrive)}
            text={
              day.hotelArrival.hotel.checkInDate === day.date
                ? `入住，${day.hotelArrival.hotel.checkInTime} 起${day.context.hotelUntil !== null ? `，最晚 ${day.hotelArrival.hotel.checkInUntil}` : ""}`
                : "回飯店"
            }
            issues={day.hotelArrival.issues}
          />
        </>
      ) : (
        endHotel && !startHotel && day.items.length === 0 && <HotelRow id="hotel-end" sync={sync} hotel={endHotel} time={endHotel.checkInTime} text="入住" />
      )}
    </section>
  );
}
