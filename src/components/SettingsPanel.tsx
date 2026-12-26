"use client";

import { BedDouble, Car, Download, FilePlus2, Plane, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { DEFAULT_GEMINI_MODEL } from "@/lib/providers/closure";
import { emptyTrip, SAMPLE_TRIP } from "@/lib/sample";
import { exportTrip, importTrip } from "@/lib/storage";
import { IS_STATIC, newId, setState, updateTrip, useApp } from "@/lib/store";
import { addDays, diffDays, fmtDate, isValidTimezone, todayIn } from "@/lib/time";
import type { Anchor, HotelAnchor, Trip } from "@/types";
import { LocationField } from "./LocationField";
import { Button, Field, IconButton, Input, Select } from "./ui";

const TIMEZONES = [
  "Asia/Tokyo", "Asia/Taipei", "Asia/Seoul", "Asia/Bangkok", "Asia/Singapore", "Asia/Hong_Kong", "Asia/Ho_Chi_Minh",
  "Europe/London", "Europe/Paris", "Europe/Berlin", "America/New_York", "America/Los_Angeles", "Australia/Sydney",
];
const patch = (p: Partial<Trip>) => updateTrip((t) => ({ ...t, ...p }));

function TripFields({ trip }: { trip: Trip }) {
  const [tz, setTz] = useState<string | null>(null);
  const setStart = (startDate: string) => {
    if (!startDate) return;
    // 改出發日時，整趟行程跟著平移，長度不變
    const shift = diffDays(trip.startDate, startDate);
    const mv = (d: string) => addDays(d, shift);
    updateTrip((t) => ({
      ...t,
      startDate,
      endDate: mv(t.endDate),
      anchors: t.anchors.map((a) => (a.kind === "hotel" ? { ...a, checkInDate: mv(a.checkInDate), checkOutDate: mv(a.checkOutDate) } : { ...a, date: mv(a.date) })),
      places: t.places.map((p) => (p.fixedDate ? { ...p, fixedDate: mv(p.fixedDate) } : p)),
      plan: Object.fromEntries(Object.entries(t.plan).map(([d, s]) => [mv(d), s])),
      closures: {},
      confirmed: {},
    }), "日期已改，機票、租車、住宿和地點一起平移");
  };
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="旅程名稱" className="col-span-2">
        <Input value={trip.name} maxLength={120} onChange={(e) => patch({ name: e.target.value })} />
      </Field>
      <Field label="出發日">
        <Input type="date" value={trip.startDate} onChange={(e) => setStart(e.target.value)} />
      </Field>
      <Field label="回程日">
        <Input type="date" value={trip.endDate} min={trip.startDate} max={addDays(trip.startDate, 59)}
          onChange={(e) => { const d = e.target.value; if (d >= trip.startDate && diffDays(trip.startDate, d) < 60) patch({ endDate: d }); }} />
      </Field>
      <Field label="目的地時區" error={tz !== null ? "找不到這個時區，例如 Asia/Tokyo" : ""}>
        <Input list="timezones" value={tz ?? trip.timezone}
          onChange={(e) => { const v = e.target.value; if (isValidTimezone(v)) { setTz(null); patch({ timezone: v }); } else setTz(v); }} />
        <datalist id="timezones">{TIMEZONES.map((t) => <option key={t} value={t} />)}</datalist>
      </Field>
      <Field label="交通方式">
        <Select value={trip.mode} onChange={(e) => patch({ mode: e.target.value as Trip["mode"] })}>
          <option value="drive">自駕</option>
          <option value="transit">大眾運輸</option>
        </Select>
      </Field>
      <Field label="每天最早出門">
        <Input type="time" value={trip.dayStart} onChange={(e) => e.target.value && patch({ dayStart: e.target.value })} />
      </Field>
      <Field label="每天最晚回飯店">
        <Input type="time" value={trip.dayEnd} onChange={(e) => e.target.value && patch({ dayEnd: e.target.value })} />
      </Field>
      <Field label="車程多抓幾 %" className="col-span-2" hint="查到的車程不含塞車和找停車位，建議 10 到 20">
        <Input type="number" inputMode="numeric" min={0} max={100} value={trip.travelBufferPct}
          onChange={(e) => patch({ travelBufferPct: Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))) })} />
      </Field>
    </div>
  );
}

function anchorTitle(a: Anchor): string {
  if (a.kind === "flight") return a.direction === "arrive" ? "抵達班機" : "出發班機";
  if (a.kind === "car") return a.action === "pickup" ? "取車" : "還車";
  return "住宿";
}
const anchorSort = (a: Anchor) => (a.kind === "hotel" ? `${a.checkInDate}${a.checkInTime}` : `${a.date}${a.time}`);

function AnchorCard({ anchor }: { anchor: Anchor }) {
  const set = (p: Partial<Anchor>) =>
    updateTrip((t) => ({ ...t, anchors: t.anchors.map((a) => (a.id === anchor.id ? ({ ...a, ...p } as Anchor) : a)) }));
  const a = anchor;
  const when = a.kind === "hotel" ? `${fmtDate(a.checkInDate)}到${fmtDate(a.checkOutDate)}` : `${fmtDate(a.date)} ${a.time}`;
  return (
    <details className="rounded-md border border-rule" open={!a.label}>
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-2 px-3 py-2 text-sm">
        <span className="font-bold">{anchorTitle(a)}</span>
        <span className="min-w-0 truncate">{a.label || "（未命名）"}</span>
        <span className="text-muted">{when}</span>
        {!a.location && <span className="text-warn">沒有座標</span>}
      </summary>
      <div className="grid grid-cols-2 gap-3 border-t border-rule p-3">
        <Field label={a.kind === "flight" ? "班機與機場" : a.kind === "car" ? "租車公司與營業所" : "飯店名稱"} className="col-span-2">
          <Input value={a.label} maxLength={120} onChange={(e) => set({ label: e.target.value })} />
        </Field>
        {a.kind === "flight" && (
          <Field label="類型" className="col-span-2">
            <Select value={a.direction} onChange={(e) => set({ direction: e.target.value as "arrive" | "depart", bufferMin: e.target.value === "arrive" ? 60 : 120 })}>
              <option value="arrive">抵達目的地</option>
              <option value="depart">離開目的地</option>
            </Select>
          </Field>
        )}
        {a.kind === "car" && (
          <Field label="類型" className="col-span-2">
            <Select value={a.action} onChange={(e) => set({ action: e.target.value as "pickup" | "return" })}>
              <option value="pickup">取車</option>
              <option value="return">還車</option>
            </Select>
          </Field>
        )}
        {a.kind !== "hotel" ? (
          <>
            <Field label="日期"><Input type="date" value={a.date} onChange={(e) => e.target.value && set({ date: e.target.value })} /></Field>
            <Field label="當地時間"><Input type="time" value={a.time} onChange={(e) => e.target.value && set({ time: e.target.value })} /></Field>
            <Field className="col-span-2" label={a.kind === "car" ? "辦手續幾分鐘" : a.direction === "arrive" ? "落地到離開機場幾分鐘" : "起飛前幾分鐘到機場"}>
              <Input type="number" inputMode="numeric" min={0} max={600} value={a.bufferMin}
                onChange={(e) => set({ bufferMin: Math.min(600, Math.max(0, Math.round(Number(e.target.value) || 0))) })} />
            </Field>
          </>
        ) : (
          <>
            <Field label="入住日"><Input type="date" value={a.checkInDate} onChange={(e) => { const d = e.target.value; if (d) set({ checkInDate: d, checkOutDate: d < a.checkOutDate ? a.checkOutDate : addDays(d, 1) }); }} /></Field>
            <Field label="退房日"><Input type="date" min={addDays(a.checkInDate, 1)} value={a.checkOutDate} onChange={(e) => e.target.value > a.checkInDate && set({ checkOutDate: e.target.value })} /></Field>
            <Field label="幾點起可入住"><Input type="time" value={a.checkInTime} onChange={(e) => e.target.value && set({ checkInTime: e.target.value })} /></Field>
            <Field label="最晚退房"><Input type="time" value={a.checkOutTime} onChange={(e) => e.target.value && set({ checkOutTime: e.target.value })} /></Field>
            <Field label="最晚入住（沒有就留空）" className="col-span-2"><Input type="time" value={a.checkInUntil ?? ""} onChange={(e) => set({ checkInUntil: e.target.value || undefined })} /></Field>
          </>
        )}
        <div className="col-span-2"><LocationField value={a.location} name={a.label} city="" onChange={(location) => set({ location })} /></div>
        <Field label="備註" className="col-span-2"><Input value={a.note} maxLength={500} onChange={(e) => set({ note: e.target.value })} /></Field>
        <div className="col-span-2 flex justify-end">
          <IconButton label={`刪除${anchorTitle(a)}`} onClick={() => updateTrip((t) => ({ ...t, anchors: t.anchors.filter((x) => x.id !== a.id) }), `已刪除${anchorTitle(a)}`)}><Trash2 size={18} /></IconButton>
        </div>
      </div>
    </details>
  );
}

function AnchorList({ trip }: { trip: Trip }) {
  const add = (kind: Anchor["kind"]) => {
    const base = { id: newId("a"), label: "", location: null, note: "" };
    const sameKind = trip.anchors.filter((a) => a.kind === kind).length;
    const last = trip.anchors.filter((a): a is HotelAnchor => a.kind === "hotel").map((h) => h.checkOutDate).sort().at(-1);
    const checkIn = last && last < trip.endDate ? last : trip.startDate;
    const out = sameKind % 2 === 1;
    const anchor: Anchor =
      kind === "flight"
        ? { ...base, kind, direction: out ? "depart" : "arrive", date: out ? trip.endDate : trip.startDate, time: out ? "18:00" : "12:00", bufferMin: out ? 120 : 60 }
        : kind === "car"
          ? { ...base, kind, action: out ? "return" : "pickup", date: out ? trip.endDate : trip.startDate, time: out ? "15:00" : "13:30", bufferMin: out ? 20 : 30 }
          : { ...base, kind, checkInDate: checkIn, checkInTime: "15:00", checkOutDate: trip.endDate > checkIn ? trip.endDate : addDays(checkIn, 1), checkOutTime: "11:00" };
    updateTrip((t) => ({ ...t, anchors: [...t.anchors, anchor] }));
  };
  const sorted = [...trip.anchors].sort((a, b) => anchorSort(a).localeCompare(anchorSort(b)));
  return (
    <>
      <p className="mb-2 text-sm text-muted">自動排程不會更動這些時間。</p>
      <div className="grid gap-2">{sorted.map((a) => <AnchorCard key={a.id} anchor={a} />)}</div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button onClick={() => add("flight")}><Plane size={16} aria-hidden />加機票</Button>
        <Button onClick={() => add("car")}><Car size={16} aria-hidden />加租車</Button>
        <Button onClick={() => add("hotel")}><BedDouble size={16} aria-hidden />加住宿</Button>
      </div>
    </>
  );
}

function Backup({ trip }: { trip: Trip }) {
  const file = useRef<HTMLInputElement>(null);
  const download = () => {
    const url = URL.createObjectURL(new Blob([exportTrip(trip)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${trip.name.replace(/[\\/:*?"<>|]/g, "") || "trip"}-${trip.startDate}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const load = async (f: File | undefined) => {
    if (!f) return;
    const r = f.size > 2_000_000 ? { ok: false as const, error: "檔案太大（上限 2 MB）" } : importTrip(await f.text());
    if (r.ok) updateTrip(() => r.trip, `已匯入「${r.trip.name}」`);
    else setState({ notice: { text: r.error, tone: "error" } });
    if (file.current) file.current.value = "";
  };
  return (
    <>
      <p className="mb-2 text-sm text-muted">行程只存在這個瀏覽器。要換裝置，就匯出檔案再到另一台匯入。</p>
      <input ref={file} type="file" accept="application/json,.json" className="sr-only" aria-label="選擇行程檔案" tabIndex={-1} onChange={(e) => load(e.target.files?.[0])} />
      <div className="flex flex-wrap gap-2">
        <Button onClick={download}><Download size={16} aria-hidden />匯出</Button>
        <Button onClick={() => file.current?.click()}><Upload size={16} aria-hidden />匯入</Button>
        <Button onClick={() => updateTrip((t) => emptyTrip(todayIn(t.timezone)), "已開新行程")}><FilePlus2 size={16} aria-hidden />開新行程</Button>
        <Button onClick={() => updateTrip(() => SAMPLE_TRIP, "已載入示範行程")}>載入示範</Button>
      </div>
    </>
  );
}

function KeyFields() {
  const { keys, capabilities } = useApp();
  const setKey = (p: Partial<typeof keys>) => setState({ keys: { ...keys, ...p } });
  const state = (on: boolean) => <span className={on ? "font-bold text-ok" : "text-warn"}>{on ? "已設定" : "未設定"}</span>;
  return (
    <div className="grid gap-3">
      <ul className="text-sm">
        <li>Google 地圖（營業時間、車程）：{state(capabilities.places)}</li>
        <li>Gemini（臨時公休公告）：{state(capabilities.gemini)}</li>
      </ul>
      {IS_STATIC ? (
        <>
          <p className="text-sm text-muted">金鑰只存在這個瀏覽器，不會匯出，也只會傳給 Google。請在 Google Cloud 把金鑰限制成只有這個網址能用。</p>
          <Field label="Google Maps Platform 金鑰" hint="要啟用 Places API (New) 和 Routes API">
            <Input type="password" autoComplete="off" value={keys.maps} onChange={(e) => setKey({ maps: e.target.value.trim() })} />
          </Field>
          <Field label="Gemini API 金鑰">
            <Input type="password" autoComplete="off" value={keys.gemini} onChange={(e) => setKey({ gemini: e.target.value.trim() })} />
          </Field>
          <Field label="Gemini 模型">
            <Input value={keys.model} placeholder={DEFAULT_GEMINI_MODEL} onChange={(e) => setKey({ model: e.target.value.trim() })} />
          </Field>
        </>
      ) : (
        <>
          <p className="text-sm text-muted">金鑰放在伺服器的 .env.local，說明寫在 .env.example。</p>
          <Field label="通行碼" hint="伺服器有設定 ACCESS_CODE 時才要填">
            <Input type="password" autoComplete="off" value={keys.accessCode} onChange={(e) => setKey({ accessCode: e.target.value })} />
          </Field>
        </>
      )}
    </div>
  );
}

export function SettingsPanel() {
  const { trip } = useApp();
  const h = "mb-2 text-base font-bold";
  return (
    <div className="grid gap-6">
      <section><h2 className={h}>行程設定</h2><TripFields trip={trip} /></section>
      <section><h2 className={h}>機票、租車、住宿</h2><AnchorList trip={trip} /></section>
      <section><h2 className={h}>備份</h2><Backup trip={trip} /></section>
      <section><h2 className={h}>查詢服務</h2><KeyFields /></section>
    </div>
  );
}
