"use client";

import { CalendarDays, MapPin, SearchCheck, Settings, Undo2, Wand2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { loadCapabilities, runAutoSchedule, runChecks } from "@/lib/actions";
import { makeLookup } from "@/lib/geo";
import { buildSchedule } from "@/lib/scheduler";
import { dayLight, summarize } from "@/lib/status";
import { setState, undo, useApp, useReady } from "@/lib/store";
import { fmtDate, fmtDuration } from "@/lib/time";
import { DayTimeline } from "./DayTimeline";
import { PlaceForm } from "./PlaceForm";
import { PlacesPanel } from "./PlacesPanel";
import { TripMap } from "./TripMap";
import { SettingsPanel } from "./SettingsPanel";
import { Unscheduled } from "./Unscheduled";
import { IconButton, LIGHT_LABEL, LightDot } from "./ui";

type View = "plan" | "places" | "settings";
const VIEWS = [
  { id: "plan", label: "行程", icon: CalendarDays },
  { id: "places", label: "地點", icon: MapPin },
  { id: "settings", label: "設定", icon: Settings },
] as const;

function Metric({ label, value, alert = false }: { label: string; value: string; alert?: boolean }) {
  return (
    <div className={`rounded px-3 py-1.5 ${alert ? "bg-[#ffd9d7] text-[#7d0f19]" : "bg-white/10"}`}>
      <dt className="text-xs">{label}</dt>
      <dd className="text-lg leading-tight font-bold tabular-nums">{value}</dd>
    </div>
  );
}

export function Planner() {
  const ready = useReady();
  const { trip, travel, busy, notice, undo: undoable, capabilities, saveError } = useApp();
  const [view, setView] = useState<View>("plan");
  const [picked, setPicked] = useState("");
  const [editing, setEditing] = useState<{ id: string | null } | null>(null);

  useEffect(() => void loadCapabilities(), []);
  const schedule = useMemo(() => buildSchedule(trip, makeLookup(travel, trip.mode, trip.travelBufferPct)), [trip, travel]);
  const summary = useMemo(() => summarize(schedule, trip), [schedule, trip]);
  const day = schedule.days.find((d) => d.date === picked) ?? schedule.days[0];

  if (!ready) return <main className="p-8 text-muted" aria-busy="true">讀取行程中…</main>;

  const missing = [!capabilities.places && "營業時間", !capabilities.gemini && "臨時公休"].filter(Boolean).join("和");
  const side = view === "plan" ? "places" : view;
  const action = "inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-bold disabled:opacity-60";

  return (
    <div className="pb-20 lg:pb-8">
      <header className="bg-head text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-3 py-4 sm:px-6">
          <div className="min-w-0 flex-1 basis-60">
            <h1 className="truncate text-2xl font-bold">{trip.name || "我的旅程"}</h1>
            <p className="text-sm text-white/80">{fmtDate(trip.startDate)}到{fmtDate(trip.endDate)}，{trip.mode === "drive" ? "自駕" : "大眾運輸"}</p>
          </div>
          <dl className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            <Metric label="總車程" value={fmtDuration(summary.travelMin)} />
            <Metric label="衝突" value={String(summary.conflicts)} alert={summary.conflicts > 0} />
            <Metric label="已確認營業" value={`${summary.verified} / ${summary.total}`} />
            <Metric label="待安排" value={String(summary.unscheduled)} />
          </dl>
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            <button type="button" disabled={busy !== null} onClick={runAutoSchedule} className={`${action} bg-white text-[#0b3b45]`}><Wand2 size={18} aria-hidden />自動排程</button>
            <button type="button" disabled={busy !== null} onClick={() => runChecks()} className={`${action} border border-white/60`}><SearchCheck size={18} aria-hidden />查核營業</button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-2 sm:px-6">
        <div role="status" aria-live="polite">
          {busy ? (
            <p className="mt-3 rounded-md bg-surface px-3 py-2 text-sm font-bold">{busy}…</p>
          ) : notice ? (
            <div className={`mt-3 flex items-center justify-between gap-2 rounded-md py-1 pl-3 text-sm ${notice.tone === "error" ? "bg-bad-bg text-bad" : "bg-surface"}`}>
              <p>{notice.text}</p>
              <IconButton label="關閉訊息" onClick={() => setState({ notice: null })}><X size={16} /></IconButton>
            </div>
          ) : null}
          {undoable && !busy && (
            <div className="mt-3 flex items-center justify-between gap-2 rounded-md bg-surface py-1 pr-1 pl-3 text-sm">
              <p>{undoable.label}</p>
              <button type="button" onClick={undo} className="inline-flex min-h-10 items-center gap-1.5 rounded px-3 font-bold text-accent hover:bg-sunken"><Undo2 size={16} aria-hidden />復原</button>
            </div>
          )}
          {saveError && <p className="mt-3 rounded-md bg-bad-bg px-3 py-2 text-sm text-bad">瀏覽器存不了檔（可能是私密視窗）。離開前請到設定匯出備份。</p>}
        </div>
        {missing && (
          <p className="mt-3 px-1 text-sm text-muted">
            沒有設定金鑰，{missing}不會自動查。請用每站的 Google Maps、IG、FB 按鈕看當天有沒有開，再勾選「我已確認當天有營業」。
            <button type="button" className="ml-1 min-h-8 font-bold text-accent underline underline-offset-4" onClick={() => setView("settings")}>設定金鑰</button>
          </p>
        )}

        <div className="mt-3 grid gap-4 lg:grid-cols-[24rem_minmax(0,1fr)] lg:items-start">
          <aside className={`rounded-lg bg-surface p-3 sm:p-4 lg:sticky lg:top-3 lg:block lg:max-h-[calc(100dvh-1.5rem)] lg:overflow-y-auto ${view === "plan" ? "hidden" : ""}`}>
            <div className="mb-3 hidden grid-cols-2 gap-1 rounded-md bg-sunken p-1 lg:grid">
              {VIEWS.slice(1).map((v) => (
                <button key={v.id} type="button" aria-pressed={side === v.id} onClick={() => setView(v.id)}
                  className={`min-h-9 rounded text-sm font-bold ${side === v.id ? "bg-surface text-accent shadow-sm" : "text-muted"}`}>{v.label}</button>
              ))}
            </div>
            {side === "settings" ? <SettingsPanel /> : <PlacesPanel schedule={schedule} onEdit={(id) => setEditing({ id })} />}
          </aside>

          <main className={`grid min-w-0 gap-4 lg:grid ${view === "plan" ? "" : "hidden"}`}>
            <nav aria-label="選擇日期" className="flex gap-2 overflow-x-auto pb-1">
              {schedule.days.map((d) => {
                const on = d.date === day?.date;
                const light = dayLight(d, trip);
                const count = d.items.filter((i) => i.type === "place").length;
                return (
                  <button key={d.date} type="button" aria-current={on ? "date" : undefined} onClick={() => setPicked(d.date)}
                    className={`min-h-12 min-w-32 flex-1 rounded-md border-2 px-3 py-1.5 text-left ${on ? "border-accent bg-surface" : "border-transparent bg-surface/60 hover:bg-surface"}`}>
                    <span className="block font-bold whitespace-nowrap">{fmtDate(d.date)}</span>
                    <span className="flex items-center gap-1.5 text-xs whitespace-nowrap text-muted">
                      {count > 0 && <LightDot light={light} />}{count ? `${count} 站，${LIGHT_LABEL[light]}` : "沒有安排"}
                    </span>
                  </button>
                );
              })}
            </nav>
            {day && <TripMap day={day} days={schedule.days} onPickDay={setPicked} />}
            {day && <DayTimeline key={day.date} day={day} days={schedule.days} onEdit={(id) => setEditing({ id })} />}
            <Unscheduled items={schedule.unscheduled} onEdit={(id) => setEditing({ id })} />
            <p className="px-1 text-xs text-muted">
              車程是估計值，當天請以導航為準。沒有 Google 金鑰時，車程來自 <a className="underline" href="https://project-osrm.org/" target="_blank" rel="noreferrer">OSRM</a>，座標來自 <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap 貢獻者</a>。
            </p>
          </main>
        </div>
      </div>

      <nav aria-label="主選單" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-rule bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        {VIEWS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-current={view === id ? "page" : undefined} onClick={() => { setView(id); window.scrollTo(0, 0); }}
            className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-bold ${view === id ? "text-accent" : "text-muted"}`}>
            <Icon size={20} aria-hidden />{label}
          </button>
        ))}
      </nav>

      {editing && (
        <PlaceForm key={editing.id ?? "new"} trip={trip} place={trip.places.find((p) => p.id === editing.id) ?? null} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}
