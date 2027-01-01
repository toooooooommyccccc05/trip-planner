"use client";

import { Pencil } from "lucide-react";
import { movePlace, removePlace } from "@/lib/actions";
import { closedWeekdays } from "@/lib/hours";
import type { Unscheduled as Item } from "@/lib/scheduler";
import { fmtDate } from "@/lib/time";
import { PlaceLinks } from "./DayTimeline";
import { Button, DeleteButton } from "./ui";

export function Unscheduled({ items, onEdit }: { items: Item[]; onEdit: (id: string) => void }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="unscheduled" className="rounded-lg bg-surface p-3 sm:p-5">
      <h2 id="unscheduled" className="text-xl font-bold">待安排（{items.length}）</h2>
      <ul className="mt-2 divide-y divide-rule">
        {items.map(({ place, reason, suggestions }) => (
          <li key={place.id} className="py-3">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <h3 className="font-bold">{place.name}</h3>
              <span className="text-sm text-muted">{place.hours ? closedWeekdays(place.hours) : "營業時間未知"}</span>
            </div>
            {place.originalName && <p className="text-sm text-muted">{place.originalName}</p>}
            <p className="text-sm text-warn">{reason}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <Button key={s.date} disabled={!s.open} onClick={() => movePlace(place, s.date)}>
                  {fmtDate(s.date)}
                  <span className={`text-xs ${s.fits ? "text-ok" : "text-muted"}`}>{!s.open ? "公休" : s.fits ? "排得下" : "會衝突"}</span>
                </Button>
              ))}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-4">
              <PlaceLinks place={place} />
              <button type="button" className="inline-flex min-h-10 items-center gap-1.5 text-sm text-muted hover:text-ink" onClick={() => onEdit(place.id)}>
                <Pencil size={15} aria-hidden /> 編輯
              </button>
              <DeleteButton name={place.name} onClick={() => removePlace(place)} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
