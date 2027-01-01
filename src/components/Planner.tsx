"use client";

import { CalendarDays, MapPin, SearchCheck, Settings, Undo2, Wand2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { loadCapabilities, runAutoSchedule, runChecks } from "@/lib/actions";
import { makeLookup } from "@/lib/geo";
import { buildSchedule } from "@/lib/scheduler";
import { summarize } from "@/lib/status";
import { setState, undo, useApp, useReady } from "@/lib/store";
import { fmtDate, fmtDuration } from "@/lib/time";
import { pickPins, type MapMode } from "@/lib/pick";
import { useActiveStop } from "@/lib/use-active-stop";
import { DayTimeline } from "./DayTimeline";
import { PlaceForm } from "./PlaceForm";
import { PlacesPanel } from "./PlacesPanel";
import { TripMap } from "./TripMap";
import { ShareDialog } from "./ShareDialog";
import { PickBar } from "./PickBar";
import { TripRows } from "./TripRows";
import { SettingsPanel } from "./SettingsPanel";
import { Unscheduled } from "./Unscheduled";
import { IconButton } from "./ui";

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
  const [mapMode, setMapMode] = useState<MapMode>("day");
  const [chosen, setChosen] = useState<string[]>([]);
  const [editing, setEditing] = useState<{ id: string | null } | null>(null);

  useEffect(() => void loadCapabilities(), []);
  const schedule = useMemo(() => buildSchedule(trip, makeLookup(travel, trip.mode, trip.travelBufferPct)), [trip, travel]);
  const summary = useMemo(() => summarize(schedule, trip), [schedule, trip]);
  const day = schedule.days.find((d) => d.date === picked) ?? schedule.days[0];
  const { active, setActive, jump } = useActiveStop(day?.date ?? "");

  const pins = useMemo(() => pickPins(trip, schedule), [trip, schedule]);
  const selected = useMemo(() => chosen.filter((id) => trip.places.some((p) => p.id === id)), [chosen, trip.places]);

  const go = (v: View) => {
    setView(v);
    setMapMode(v === "places" ? "pick" : "day");
  };
  const toggle = (id: string) => {
    setMapMode("pick");
    setChosen((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  };
  const showDay = (date: string) => {
    setPicked(date);
    setMapMode("day");
  };

  if (!ready) return <main className="p-8 text-muted" aria-busy="true">讀取行程中…</main>;

  const missing = [!capabilities.places && "營業時間", !capabilities.gemini && "臨時公休"].filter(Boolean).join("和");
  const action = "inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-bold disabled:opacity-60";

  return (
    <div className="pb-20 lg:pb-8">
      <header className="bg-head text-white">
        <div className="mx-auto flex max-w-[100rem] flex-wrap items-center gap-x-6 gap-y-3 px-3 py-4 sm:px-6">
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

      <div className="mx-auto max-w-[100rem] px-2 sm:px-6">
        <div role="status" aria-live="polite">
          {busy ? (
            <p className="mt-3 rounded-md bg-surface px-3 py-2 text-sm font-bold">{busy}…</p>
          ) : notice ? (
            <div className={`mt-3 flex items-center justify-between gap-2 rounded-md py-1 pl-3 text-sm ${notice.tone === "error" ? "bg-bad-bg text-bad" : "bg-surface"}`}>
              <p>{notice.text}</p>
              <IconButton label="關閉訊息" onClick={() => setState({ notice: null })}><X size={16} /></IconButton>
            </div>
          ) : null}
          {saveError && <p className="mt-3 rounded-md bg-bad-bg px-3 py-2 text-sm text-bad">瀏覽器存不了檔（可能是私密視窗）。離開前請到設定匯出備份。</p>}
        </div>
        {missing && (
          <p className="mt-3 px-1 text-sm text-muted">
            沒有設定金鑰，{missing}不會自動查。請用每站的 Google Maps、IG、FB 按鈕看當天有沒有開，再勾選「我已確認當天有營業」。
            <button type="button" className="ml-1 min-h-8 font-bold text-accent underline underline-offset-4" onClick={() => go("settings")}>設定金鑰</button>
          </p>
        )}

        <div className="mt-3 flex flex-col gap-3 lg:grid lg:grid-cols-[minmax(24rem,5fr)_minmax(0,7fr)] lg:grid-rows-[auto_auto_1fr] lg:gap-x-4">
          <div className="hidden grid-cols-3 gap-1 rounded-lg bg-surface p-1 lg:grid">
            {VIEWS.map((v) => (
              <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => go(v.id)}
                className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-md text-sm font-bold ${view === v.id ? "bg-accent text-on-accent" : "text-muted hover:bg-sunken"}`}>
                <v.icon size={16} aria-hidden />{v.label}
              </button>
            ))}
          </div>
          {view === "plan" && day && <TripRows days={schedule.days} current={day.date} onPick={setPicked} />}
          {day && (
            <TripMap day={day} days={schedule.days} active={view === "plan" ? active : null} onPickDay={setPicked}
              places={pins} selected={selected} picking={view === "places"} mode={mapMode} onMode={setMapMode}
              onToggle={(id) => {
                toggle(id);
                document.querySelector(`[data-place="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" });
              }}
              onPickStop={(id) => { go("plan"); requestAnimationFrame(() => jump(id)); }}
              className={`!sticky top-0 z-20 lg:top-3 lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:block ${view === "settings" ? "hidden" : ""}`} />
          )}
          <main className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-3">
            {view === "plan" && (
              <>
                {day && <DayTimeline key={day.date} day={day} days={schedule.days} sync={{ active, setActive }} onEdit={(id) => setEditing({ id })} />}
                <Unscheduled items={schedule.unscheduled} onEdit={(id) => setEditing({ id })} />
              </>
            )}
            {view === "places" && <div className="rounded-lg bg-surface p-3 sm:p-4"><PlacesPanel schedule={schedule} selected={selected} onSelect={(ids) => { setChosen(ids); setMapMode("pick"); }} onToggle={toggle} onArranged={showDay} onEdit={(id) => setEditing({ id })} /></div>}
            {view === "settings" && <div className="rounded-lg bg-surface p-3 sm:p-4"><SettingsPanel /></div>}
            <p className="px-1 text-xs text-muted">
              地圖的線只表示先後順序，不是實際道路。車程是估計值，當天請以導航為準。沒有 Google 金鑰時，車程來自 <a className="underline" href="https://project-osrm.org/" target="_blank" rel="noreferrer">OSRM</a>，座標來自 <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap 貢獻者</a>。
            </p>
          </main>
        </div>
      </div>

      <div className="pointer-events-none fixed inset-x-2 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md space-y-2 *:pointer-events-auto lg:bottom-4">
        <div role="status" aria-live="polite">
          {undoable && !busy && !(view === "places" && selected.length) && (
            <div className="flex items-center gap-1 rounded-md bg-head py-1 pr-1 pl-4 text-sm text-white shadow-lg">
              <p className="min-w-0 flex-1">{undoable.label}</p>
              <button type="button" onClick={undo} className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded px-3 font-bold hover:bg-white/15"><Undo2 size={16} aria-hidden />復原</button>
              <IconButton label="關閉訊息" className="!text-white hover:!bg-white/15" onClick={() => setState({ undo: null })}><X size={16} /></IconButton>
            </div>
          )}
        </div>
        {view === "places" && day && selected.length > 0 && (
          <PickBar selected={selected} dates={schedule.days.map((d) => d.date)} current={day.date} onClear={() => setChosen([])} onDone={showDay} />
        )}
      </div>

      <nav aria-label="主選單" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-rule bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        {VIEWS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-current={view === id ? "page" : undefined} onClick={() => { go(id); window.scrollTo(0, 0); }}
            className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-bold ${view === id ? "text-accent" : "text-muted"}`}>
            <Icon size={20} aria-hidden />{label}
          </button>
        ))}
      </nav>

      <ShareDialog onDone={() => go("places")} />
      {editing && (
        <PlaceForm key={editing.id ?? "new"} trip={trip} place={trip.places.find((p) => p.id === editing.id) ?? null} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}
