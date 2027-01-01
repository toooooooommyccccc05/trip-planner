"use client";

import { Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { removePlace, savePlace } from "@/lib/actions";
import { parseLatLng, parseMapsName } from "@/lib/geo";
import { hoursToText, parseHoursText } from "@/lib/hours";
import { searchName } from "@/lib/links";
import { newId } from "@/lib/store";
import { dateRange, fmtDate, weekdayName } from "@/lib/time";
import type { Category, Interval, MealSlot, Place, Trip } from "@/types";
import { LocationField } from "./LocationField";
import { Button, Field, IconButton, Input, Select } from "./ui";

const WEEK = [1, 2, 3, 4, 5, 6, 0];

function blank(): Place {
  return { id: newId("p"), name: "", city: "", category: "restaurant", stayMin: 60, slot: "any", url: "", note: "", location: null, hours: null };
}

export function PlaceForm({ place, trip, onClose }: { place: Place | null; trip: Trip; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [p, setP] = useState<Place>(() => place ?? blank());
  const [stay, setStay] = useState(String(p.stayMin));
  const [hours, setHours] = useState<string[]>(() => WEEK.map((d) => (p.hours ? hoursToText(p.hours.weekly[d]) : "")));
  const [hoursEdited, setHoursEdited] = useState(false);
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<Place>) => setP((old) => ({ ...old, ...patch }));

  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);

  const stayMin = Number(stay);
  const parsedHours = hours.map(parseHoursText);
  const errors = {
    name: p.name.trim() ? "" : "請填名稱",
    stay: Number.isInteger(stayMin) && stayMin >= 5 && stayMin <= 1440 ? "" : "請填 5 到 1440 之間的整數",
    url: !p.url || /^https?:\/\//i.test(p.url) ? "" : "網址要用 http 或 https 開頭",
    hours: hoursEdited && parsedHours.some((h) => h === null) ? "格式要像 11:30-14:00, 17:00-20:30" : "",
  };

  const pasteUrl = (url: string) => {
    const location = parseLatLng(url);
    const name = parseMapsName(url);
    set({ url: url.trim(), ...(location ? { location } : {}), ...(name && !p.name ? { name } : {}) });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (Object.values(errors).some(Boolean)) return;
    let next: Place = { ...p, name: p.name.trim(), city: p.city.trim(), stayMin };
    if (!next.fixedDate) next.reservedTime = undefined;
    if (hoursEdited) {
      const weekly: Interval[][] = Array.from({ length: 7 }, () => []);
      WEEK.forEach((d, i) => (weekly[d] = parsedHours[i]!));
      next = { ...next, hours: hours.every((h) => !h.trim()) ? null : { source: "manual", weekly } };
    }
    savePlace(next);
    onClose();
  };
  const remove = () => {
    removePlace(p);
    onClose();
  };

  return (
    <dialog
      ref={dialog}
      onCancel={onClose}
      aria-labelledby="place-form-title"
      className="m-auto max-h-[92dvh] w-[min(40rem,calc(100vw-1rem))] rounded-lg bg-surface p-0 text-ink backdrop:bg-black/50"
    >
      <form onSubmit={submit} noValidate>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-rule bg-surface py-2 pr-2 pl-4">
          <h2 id="place-form-title" className="text-lg font-bold">{place ? "編輯地點" : "新增地點"}</h2>
          <IconButton label="關閉" onClick={onClose}><X size={20} /></IconButton>
        </div>
        <div className="grid grid-cols-2 gap-3 p-4">
          <Field label="網址（IG、FB、Google Maps 或官網）" className="col-span-2" error={errors.url} hint="貼 Google Maps 的完整網址，會自動帶入名稱和位置">
            <Input type="url" value={p.url} onChange={(e) => pasteUrl(e.target.value)} placeholder="https://" />
          </Field>
          <Field label="名稱" error={tried ? errors.name : ""}>
            <Input value={p.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} />
          </Field>
          <Field label="原文店名（選填）" hint="搜尋和導航會用這個">
            <Input value={p.originalName ?? ""} onChange={(e) => set({ originalName: e.target.value || undefined })} maxLength={120} />
          </Field>
          <Field label="城市或區域" className="col-span-2">
            <Input value={p.city} onChange={(e) => set({ city: e.target.value })} maxLength={80} />
          </Field>
          <div className="col-span-2">
            <LocationField value={p.location} name={searchName(p)} city={p.city} onChange={(location) => set({ location })} />
          </div>
          <Field label="類別">
            <Select value={p.category} onChange={(e) => set({ category: e.target.value as Category })}>
              <option value="restaurant">餐廳</option>
              <option value="attraction">景點</option>
              <option value="shopping">購物</option>
            </Select>
          </Field>
          <Field label="停留幾分鐘" error={errors.stay}>
            <Input type="number" inputMode="numeric" min={5} max={1440} step={5} value={stay} onChange={(e) => setStay(e.target.value)} />
          </Field>
          <Field label="偏好時段">
            <Select value={p.slot} onChange={(e) => set({ slot: e.target.value as MealSlot })}>
              <option value="any">不限</option>
              <option value="breakfast">早餐 07:00–10:00</option>
              <option value="lunch">午餐 11:00–14:00</option>
              <option value="dinner">晚餐 17:00–20:30</option>
            </Select>
          </Field>
          <Field label="打烊前幾分鐘停止點餐">
            <Input type="number" inputMode="numeric" min={0} max={240} value={p.lastOrderMin ?? ""} placeholder="0"
              onChange={(e) => set({ lastOrderMin: e.target.value ? Math.min(240, Math.max(0, Math.round(Number(e.target.value)))) : undefined })} />
          </Field>
          <Field label="指定日期">
            <Select value={p.fixedDate ?? ""} onChange={(e) => set({ fixedDate: e.target.value || undefined })}>
              <option value="">不指定</option>
              {dateRange(trip.startDate, trip.endDate).map((d) => <option key={d} value={d}>{fmtDate(d)}</option>)}
            </Select>
          </Field>
          <Field label="已訂位的時間" hint={p.fixedDate ? undefined : "先選指定日期"}>
            <Input type="time" disabled={!p.fixedDate} value={p.reservedTime ?? ""} onChange={(e) => set({ reservedTime: e.target.value || undefined })} />
          </Field>
          <Field label="備註" className="col-span-2">
            <Input value={p.note} maxLength={500} onChange={(e) => set({ note: e.target.value })} />
          </Field>

          <fieldset className="col-span-2 min-w-0 rounded-md border border-rule p-3">
            <legend className="px-1 text-sm font-bold">營業時間</legend>
            <p className="mb-2 text-xs text-muted">
              {p.hours?.source === "google" ? "目前是 Google 的資料。" : p.hours?.source === "assumed" ? "目前是假設值，請改成實際時間。" : ""}
              空白代表公休，例如 11:30-14:00, 17:00-20:30。自己改過就不會再被查詢結果蓋掉。
            </p>
            <div className="grid gap-1.5">
              {WEEK.map((d, i) => (
                <div key={d} className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-2">
                  <label htmlFor={`h-${d}`} className="text-sm">{weekdayName(d)}</label>
                  <Input
                    id={`h-${d}`}
                    value={hours[i]}
                    aria-invalid={hoursEdited && parsedHours[i] === null}
                    placeholder={hoursEdited || p.hours ? "公休" : "未知"}
                    onChange={(e) => {
                      setHoursEdited(true);
                      setHours(hours.map((h, j) => (j === i ? e.target.value : h)));
                    }}
                  />
                  {i === 0 ? (
                    <Button onClick={() => { setHoursEdited(true); setHours(hours.map(() => hours[0])); }}>套用每天</Button>
                  ) : <span />}
                </div>
              ))}
            </div>
            {errors.hours && <p className="mt-2 text-xs text-bad">{errors.hours}</p>}
          </fieldset>
        </div>
        <div className="sticky bottom-0 flex justify-between gap-2 border-t border-rule bg-surface p-3">
          {place ? <Button tone="danger" onClick={remove}><Trash2 size={16} aria-hidden />刪除</Button> : <span />}
          <div className="flex gap-2">
            <Button onClick={onClose}>取消</Button>
            <Button tone="primary" type="submit">{place ? "儲存" : "新增地點"}</Button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
