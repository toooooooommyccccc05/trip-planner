"use client";

import {
  closestCenter, DndContext, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Plus } from "lucide-react";
import { useId, type DOMAttributes } from "react";
import { movePlace, placeAt } from "@/lib/actions";
import { dayColor } from "@/lib/day-color";
import { closedWeekdays } from "@/lib/hours";
import { dropTarget, placeRows, type PlaceRow } from "@/lib/place-rows";
import type { TripSchedule } from "@/lib/scheduler";
import { placeStatus } from "@/lib/status";
import { useApp } from "@/lib/store";
import { fmtDate, fmtDuration } from "@/lib/time";
import type { DateStr, Light, Place } from "@/types";
import { DateSelect } from "./DateSelect";
import { Button, LightDot, LIGHT_LABEL } from "./ui";

function DayRow({ row, color }: { row: Extract<PlaceRow, { kind: "day" }>; color: string }) {
  const { setNodeRef, transform, transition } = useSortable({ id: row.id, disabled: { draggable: true } });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className="flex items-center gap-2 pt-4 pb-1 select-none">
      <span aria-hidden className="h-5 w-1.5 rounded-full" style={{ background: color }} />
      <h3 className="font-bold">{row.date ? fmtDate(row.date) : "待安排"}</h3>
      <span className="text-sm text-muted">{row.count ? `${row.count} 個地點` : row.date ? "還沒有安排，可以把地點拖過來" : "沒有"}</span>
    </li>
  );
}

interface ItemProps {
  row: Extract<PlaceRow, { kind: "place" }>;
  place: Place;
  light?: Light;
  color: string;
  dates: DateStr[];
  onEdit: (id: string) => void;
}

function PlaceItem({ row, place, light, color, dates, onEdit }: ItemProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: row.id });
  // 整列都能按住拖；鍵盤操作留給握把，店名按 Enter 才會是編輯
  const { onMouseDown, onTouchStart } = (listeners ?? {}) as DOMAttributes<HTMLButtonElement>;
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`flex items-center gap-1 rounded-md border bg-surface pr-1.5 select-none [-webkit-touch-callout:none] ${isDragging ? "relative z-20 border-accent shadow-lg" : "border-rule"}`}>
      <button ref={setActivatorNodeRef} {...attributes} {...listeners} type="button" aria-label={`拖曳移動 ${place.name}`}
        className="inline-flex h-14 w-9 shrink-0 cursor-grab touch-none items-center justify-center text-muted hover:text-ink">
        <GripVertical size={18} aria-hidden />
      </button>
      <button type="button" onMouseDown={onMouseDown} onTouchStart={onTouchStart} onClick={() => onEdit(place.id)} title="點一下編輯，按住可以拖拉" className="flex min-h-14 min-w-0 flex-1 items-center gap-2.5 text-left">
        <span className={`flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${row.number ? "text-surface" : "border-2 border-muted"}`}
          style={row.number ? { background: color } : undefined}>{row.number}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-bold">{place.name}</span>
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

export function PlacesPanel({ schedule, onEdit }: { schedule: TripSchedule; onEdit: (id: string | null) => void }) {
  const { trip } = useApp();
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
          <p className="mt-3 text-sm text-muted">按住地點可以拖拉，換順序或換到別天。也可以從右邊選日期。</p>
          <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} autoScroll={{ acceleration: 4, threshold: { x: 0, y: 0.15 } }} onDragEnd={onDragEnd}>
            <SortableContext items={rows.map((r) => r.id)} strategy={verticalListSortingStrategy}>
              <ul className="space-y-1.5">
                {rows.map((r) => {
                  if (r.kind === "day") return <DayRow key={r.id} row={r} color={color(r.date)} />;
                  const place = places.get(r.id);
                  return place && <PlaceItem key={r.id} row={r} place={place} light={lights.get(r.id)} color={color(r.date)} dates={dates} onEdit={onEdit} />;
                })}
              </ul>
            </SortableContext>
          </DndContext>
        </>
      )}
    </section>
  );
}
