"use client";

import { dayColor } from "@/lib/day-color";
import { dayBlocks, timeAxis } from "@/lib/rhythm";
import type { DaySchedule } from "@/lib/scheduler";
import { dayLight } from "@/lib/status";
import { useApp } from "@/lib/store";
import { fmt, fmtDate } from "@/lib/time";
import { LIGHT_LABEL, LightDot } from "./ui";

/** 整趟時間表，同時是日期選單：一列一天，共用時間軸，看得出哪天趕、哪裡有空檔 */
export function TripRows({ days, current, onPick }: { days: DaySchedule[]; current: string; onPick: (date: string) => void }) {
  const { trip } = useApp();
  const rows = days.map(dayBlocks);
  const axis = timeAxis(rows);
  const x = (t: number) => `${((t - axis.from) / (axis.to - axis.from)) * 100}%`;
  const grid = "grid grid-cols-[5.75rem_minmax(0,1fr)] gap-x-2 px-2 sm:px-3";

  return (
    <nav aria-label="選擇日期" className="rounded-lg bg-surface py-2">
      <div className={`${grid} text-xs text-muted`} aria-hidden>
        <span />
        <div className="relative mr-2 h-5">
          {axis.ticks.map((t) => (
            <span key={t} className="absolute -translate-x-1/2 whitespace-nowrap tabular-nums" style={{ left: x(t) }}>{(t / 60) % 24}時</span>
          ))}
        </div>
      </div>
      <div className="max-h-96 overflow-y-auto">
        {days.map((d, i) => {
          const on = d.date === current;
          const light = dayLight(d, trip);
          const count = rows[i].filter((b) => b.kind === "place").length;
          return (
            <button key={d.date} type="button" aria-current={on ? "date" : undefined} onClick={() => onPick(d.date)}
              className={`${grid} w-full items-center py-1.5 text-left ${on ? "bg-sunken" : "hover:bg-sunken/60"}`}
              style={{ boxShadow: on ? `inset 4px 0 0 ${dayColor(i)}` : undefined }}>
              <span className="pl-1.5">
                <span className="block text-sm font-bold whitespace-nowrap">{fmtDate(d.date)}</span>
                <span className="flex items-center gap-1.5 text-xs whitespace-nowrap text-muted">
                  {count > 0 && <LightDot light={light} />}{count ? `${count} 站` : "沒有安排"}
                  {count > 0 && <span className="sr-only">，{LIGHT_LABEL[light]}</span>}
                </span>
              </span>
              <span className="relative mr-2 block h-8" aria-hidden>
                {axis.ticks.map((t) => <span key={t} className="absolute inset-y-0 w-px bg-rule" style={{ left: x(t) }} />)}
                {rows[i].map((b) => {
                  const box = { left: x(b.from), width: `calc(${x(b.to)} - ${x(b.from)})` };
                  if (b.kind === "move") return <span key={b.id} className="absolute top-1/2 h-1 -translate-y-1/2" style={{ ...box, background: dayColor(i), opacity: 0.45 }} />;
                  return (
                    <span key={b.id} title={`${fmt(b.from)}–${fmt(b.to)} ${b.label}`}
                      className={`absolute inset-y-1 flex items-center justify-center overflow-hidden rounded-[3px] text-xs font-bold ${b.conflict ? "outline-2 outline-offset-1 outline-bad" : ""}`}
                      style={{ ...box, background: b.kind === "place" ? dayColor(i) : "var(--muted)", color: "var(--surface)" }}>
                      {b.number}
                    </span>
                  );
                })}
              </span>
            </button>
          );
        })}
      </div>
      <p className="flex flex-wrap gap-x-4 px-3 pt-1 text-xs text-muted" aria-hidden>
        <span>色塊：停留</span><span>細線：移動</span><span>灰塊：機票、租車</span><span>空白：空檔</span>
      </p>
    </nav>
  );
}
