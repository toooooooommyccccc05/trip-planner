"use client";

import {
  closestCenter, DndContext, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { BedDouble, GripVertical, Plus, Wand2 } from "lucide-react";
import { useId, type DOMAttributes } from "react";
import { arrangeInto, movePlace, placeAt } from "@/lib/actions";
import { dayColor } from "@/lib/day-color";
import { closedWeekdays } from "@/lib/hours";
import { dropTarget, placeRows, type PlaceRow } from "@/lib/place-rows";
import type { TripSchedule } from "@/lib/scheduler";
import { placeStatus } from "@/lib/status";
import { useApp } from "@/lib/store";
import { fmt, fmtDate, fmtDuration } from "@/lib/time";
import type { DateStr, Light, Place } from "@/types";
import { DateSelect } from "./DateSelect";
import { EVENT_ICON, eventText } from "./DayTimeline";
import { Button, LightDot, LIGHT_LABEL } from "./ui";

function DayRow({ row, color, busy, onArrange }: { row: Extract<PlaceRow, { kind: "day" }>; color: string; busy: boolean; onArrange: (date: DateStr) => void }) {
  const { date } = row;
  const { setNodeRef, transform, transition } = useSortable({ id: row.id, disabled: { draggable: true } });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className="flex items-center gap-2 pt-4 pb-1 select-none">
      <span aria-hidden className="h-5 w-1.5 rounded-full" style={{ background: color }} />
      <h3 className="font-bold">{row.date ? fmtDate(row.date) : "待安排"}</h3>
      <span className="text-sm text-muted">{row.count ? `${row.count} 個地點` : row.date ? "還沒有安排，可以把地點拖過來" : "沒有"}</span>
      {date && row.count > 1 && (
        <button type="button" disabled={busy} onClick={() => onArrange(date)} className="ml-auto inline-flex min-h-10 items-center gap-1.5 rounded px-2 text-sm font-bold text-accent hover:bg-sunken disabled:opacity-50">
          <Wand2 size={15} aria-hidden />排順序
        </button>
      )}
    </li>
  );
}

/** 機票、租車、飯店：時間固定，只顯示、不能拖也不能勾 */
function FixedRow({ row }: { row: Extract<PlaceRow, { kind: "event" | "hotel" }> }) {
  const { setNodeRef, transform, transition } = useSortable({ id: row.id, disabled: { draggable: true } });
  const Icon = row.kind === "hotel" ? BedDouble : EVENT_ICON[row.item.event.kind];
  const name = row.kind === "hotel" ? row.hotel.label || "住宿" : row.item.event.label || "（未命名）";
  const text =
    row.kind === "event" ? eventText(row.item)
      : row.leaving ? (row.hotel.checkOutDate === row.date ? `退房出發，最晚 ${row.hotel.checkOutTime}` : "從飯店出發")
        : row.hotel.checkInDate === row.date ? `入住，${row.hotel.checkInTime} 起` : "回飯店";
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className="flex items-center gap-2.5 rounded-md border-l-4 border-accent bg-sunken px-3 py-2 select-none">
      <Icon size={20} className="shrink-0 text-accent" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bold">{name}</span>
        <span className="block text-xs text-muted">{text}</span>
      </span>
      <span className="shrink-0 text-sm font-bold tabular-nums">{row.kind === "hotel" ? row.time : fmt(row.item.start)}</span>
    </li>
  );
}

interface ItemProps {
  row: Extract<PlaceRow, { kind: "place" }>;
  place: Place;
  light?: Light;
  color: string;
  dates: DateStr[];
  checked: boolean;
  onToggle: (id: string) => void;
  onEdit: (id: string) => void;
}

function PlaceItem({ row, place, light, color, dates, checked, onToggle, onEdit }: ItemProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: row.id });
  // 整列都能按住拖；鍵盤操作留給握把，店名按 Enter 才會是編輯
  const { onMouseDown, onTouchStart } = (listeners ?? {}) as DOMAttributes<HTMLButtonElement>;
  return (
    <li ref={setNodeRef} data-place={place.id} style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`flex scroll-mt-[calc(38dvh+1rem)] scroll-mb-44 items-center rounded-md border pr-1.5 lg:scroll-mt-4 lg:scroll-mb-28 select-none [-webkit-touch-callout:none] ${isDragging ? "relative z-20 border-accent bg-surface shadow-lg" : checked ? "border-accent bg-sunken" : "border-rule bg-surface"}`}>
      <label className="flex h-14 w-10 shrink-0 cursor-pointer items-center justify-center">
        <input type="checkbox" className="size-5 accent-accent" aria-label={`選取 ${place.name}`} checked={checked} onChange={() => onToggle(place.id)} />
      </label>
      <button ref={setActivatorNodeRef} {...attributes} {...listeners} type="button" aria-label={`拖曳移動 ${place.name}`}
        className="hidden h-14 w-7 shrink-0 cursor-grab touch-none items-center justify-center text-muted hover:text-ink sm:inline-flex">
        <GripVertical size={18} aria-hidden />
      </button>
      <button type="button" onMouseDown={onMouseDown} onTouchStart={onTouchStart} onClick={() => onEdit(place.id)} title="點一下編輯，按住可以拖拉" className="mr-1 flex min-h-14 min-w-0 flex-1 items-center gap-2 text-left">
        <span className={`flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${row.number ? "text-surface" : "border-2 border-muted"}`}
          style={row.number ? { background: color } : undefined}>{row.number}</span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 leading-snug font-bold break-words">{place.name}</span>
          <span className="flex items-center gap-1.5 text-xs text-muted">
            {light && <><LightDot light={light} /><span className="sr-only">{LIGHT_LABEL[light]}</span></>}
            <span className="truncate">
              {fmtDuration(place.stayMin)}{place.city && `，${place.city}`}{place.hours ? `，${closedWeekdays(place.hours)}` : "，營業時間未知"}{!place.location && "，沒有座標"}
            </span>
          </span>
        </span>
      </button>
      <DateSelect place={place} value={row.date} dates={dates} />
    </li>
  );
}

interface PanelProps {
  schedule: TripSchedule;
  selected: string[];
  onSelect: (ids: string[]) => void;
  onToggle: (id: string) => void;
  onArranged: (date: DateStr) => void;
  onEdit: (id: string | null) => void;
}

export function PlacesPanel({ schedule, selected, onSelect, onToggle, onArranged, onEdit }: PanelProps) {
  const { trip, busy } = useApp();
  const dndId = useId();
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // 手指要先按住一下，才不會跟捲動頁面打架
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const rows = placeRows(schedule);
  const places = new Map(trip.places.map((p) => [p.id, p]));
  const dates = schedule.days.map((d) => d.date);
  const color = (date: DateStr | null) => (date ? dayColor(dates.indexOf(date)) : "var(--muted)");
  const lights = new Map<string, Light>();
  for (const d of schedule.days) for (const i of d.items) if (i.type === "place") lights.set(i.id, placeStatus(i, d.date, trip).light);

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const place = places.get(String(active.id));
    const target = over && dropTarget(rows, String(active.id), String(over.id));
    if (!place || !target) return;
    const { date, after, before } = target;
    const day = schedule.days.find((d) => d.date === date);
    if (!day || (!after && !before)) return movePlace(place, date);
    const seq = day.items.map((i) => i.id).filter((id) => id !== place.id);
    seq.splice(after ? seq.indexOf(after) + 1 : seq.indexOf(before!), 0, place.id);
    placeAt(place, day.date, seq);
  };

  return (
    <section aria-label="地點清單">
      <Button tone="primary" className="w-full" onClick={() => onEdit(null)}><Plus size={18} aria-hidden />新增地點</Button>
      {trip.places.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">把想吃的餐廳和想去的景點加進來，再按「自動排程」。</p>
      ) : (
        <>
          <div className="mt-3 flex items-start gap-2">
            <p className="flex-1 text-sm text-muted">勾選想去的地點（點地圖上的圖示也可以），再選日期，順序會依營業時間和遠近排好。也可以按住拖拉。</p>
            <button type="button" onClick={() => onSelect(selected.length === trip.places.length ? [] : trip.places.map((p) => p.id))} className="min-h-10 shrink-0 rounded px-2 text-sm font-bold text-accent hover:bg-sunken">
              {selected.length === trip.places.length ? "全不選" : "全選"}
            </button>
          </div>
          <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} autoScroll={{ acceleration: 4, threshold: { x: 0, y: 0.15 } }} onDragEnd={onDragEnd}>
            <SortableContext items={rows.map((r) => r.id)} strategy={verticalListSortingStrategy}>
              <ul className="space-y-1.5">
                {rows.map((r) => {
                  if (r.kind === "day") return <DayRow key={r.id} row={r} color={color(r.date)} busy={busy !== null} onArrange={async (d) => { if (await arrangeInto(d)) onArranged(d); }} />;
                  if (r.kind !== "place") return <FixedRow key={r.id} row={r} />;
                  const place = places.get(r.id);
                  return place && <PlaceItem key={r.id} row={r} place={place} light={lights.get(r.id)} color={color(r.date)} dates={dates} checked={selected.includes(r.id)} onToggle={onToggle} onEdit={onEdit} />;
                })}
              </ul>
            </SortableContext>
          </DndContext>
        </>
      )}
    </section>
  );
}
