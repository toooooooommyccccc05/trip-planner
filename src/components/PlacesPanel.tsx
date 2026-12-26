"use client";

import { Plus } from "lucide-react";
import { closedWeekdays } from "@/lib/hours";
import type { TripSchedule } from "@/lib/scheduler";
import { placeStatus } from "@/lib/status";
import { useApp } from "@/lib/store";
import { fmtDate, fmtDuration } from "@/lib/time";
import type { Light } from "@/types";
import { Button, LightDot, LIGHT_LABEL } from "./ui";

export function PlacesPanel({ schedule, onEdit }: { schedule: TripSchedule; onEdit: (id: string | null) => void }) {
  const { trip } = useApp();
  const where = new Map<string, { date: string; light: Light }>();
  for (const d of schedule.days) {
    for (const i of d.items) if (i.type === "place") where.set(i.id, { date: d.date, light: placeStatus(i, d.date, trip).light });
  }
  return (
    <section aria-label="地點清單">
      <Button tone="primary" className="w-full" onClick={() => onEdit(null)}><Plus size={18} aria-hidden />新增地點</Button>
      {trip.places.length === 0 && <p className="py-6 text-center text-sm text-muted">把想吃的餐廳和想去的景點加進來，再按「自動排程」。</p>}
      <ul className="mt-2 divide-y divide-rule">
        {trip.places.map((p) => {
          const at = where.get(p.id);
          return (
            <li key={p.id}>
              <button type="button" onClick={() => onEdit(p.id)} className="flex w-full items-center gap-3 rounded px-1 py-2.5 text-left hover:bg-sunken">
                {at ? <><LightDot light={at.light} /><span className="sr-only">{LIGHT_LABEL[at.light]}</span></> : <span className="size-2.5 shrink-0 rounded-full border border-muted" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{p.name}</span>
                  <span className="block truncate text-xs text-muted">
                    {fmtDuration(p.stayMin)}{p.city && `，${p.city}`}{p.hours ? `，${closedWeekdays(p.hours)}` : "，營業時間未知"}{!p.location && "，沒有座標"}
                  </span>
                </span>
                <span className="shrink-0 text-sm text-muted">{at ? fmtDate(at.date) : "待安排"}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
