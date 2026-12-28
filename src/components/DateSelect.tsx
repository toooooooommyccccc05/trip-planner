"use client";

import { movePlace } from "@/lib/actions";
import { ownIntervals } from "@/lib/hours";
import { fmtDate } from "@/lib/time";
import type { DateStr, Place } from "@/types";
import { Select } from "./ui";

/** 直接把地點換到別天，公休的日子會標出來 */
export function DateSelect({ place, value, dates }: { place: Place; value: DateStr | null; dates: DateStr[] }) {
  return (
    <Select aria-label={`${place.name} 的日期`} className="!w-[7.25rem] shrink-0 !px-1.5" value={value ?? ""} onChange={(e) => movePlace(place, e.target.value || null)}>
      {dates.map((d) => (
        <option key={d} value={d}>{fmtDate(d)}{place.hours && !ownIntervals(place.hours, d).length ? " 公休" : ""}</option>
      ))}
      <option value="">待安排</option>
    </Select>
  );
}
