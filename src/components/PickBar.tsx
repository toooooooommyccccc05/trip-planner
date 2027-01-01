"use client";

import { Wand2, X } from "lucide-react";
import { useState } from "react";
import { arrangeInto, unschedule } from "@/lib/actions";
import { ownIntervals } from "@/lib/hours";
import { useApp } from "@/lib/store";
import { fmtDate } from "@/lib/time";
import type { DateStr } from "@/types";
import { Button, IconButton, Select } from "./ui";

/** 選了地點才出現：挑日期，按一下就排進去 */
export function PickBar({ selected, dates, current, onClear, onDone }: { selected: string[]; dates: DateStr[]; current: DateStr; onClear: () => void; onDone: (date: DateStr) => void }) {
  const { trip, busy } = useApp();
  const [chosen, setChosen] = useState<string | null>(null);
  const date = chosen === "" || (chosen && dates.includes(chosen)) ? chosen : current;
  const closed = date ? trip.places.filter((p) => selected.includes(p.id) && p.hours && !ownIntervals(p.hours, date).length) : [];
  const submit = async () => {
    if (!date) {
      unschedule(selected);
      onClear();
    } else if (await arrangeInto(date, selected)) {
      onClear();
      onDone(date);
    }
  };
  return (
    <section aria-label="排進某一天" className="rounded-lg border-2 border-accent bg-surface p-2 shadow-lg">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 pl-1 text-sm font-bold">已選 {selected.length} 個</p>
        <Select aria-label="排進哪一天" className="!w-[7.25rem] shrink-0 !px-1.5" value={date} onChange={(e) => setChosen(e.target.value)}>
          {dates.map((d) => <option key={d} value={d}>{fmtDate(d)}</option>)}
          <option value="">待安排</option>
        </Select>
        <Button tone="primary" className="shrink-0" disabled={busy !== null} onClick={submit}>
          <Wand2 size={16} aria-hidden />{busy ? "計算中…" : date ? "排進去" : "移過去"}
        </Button>
        <IconButton label="取消選取" onClick={onClear}><X size={18} /></IconButton>
      </div>
      {closed.length > 0 && <p className="px-1 pt-1 text-sm text-warn">這天公休：{closed.map((p) => p.name).join("、")}</p>}
    </section>
  );
}
