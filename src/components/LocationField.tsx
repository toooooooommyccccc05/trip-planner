"use client";

import { LocateFixed } from "lucide-react";
import { useState } from "react";
import { queryPlace } from "@/lib/actions";
import { parseLatLng } from "@/lib/geo";
import type { LatLng } from "@/types";
import { Button, Field, Input } from "./ui";

const show = (l: LatLng | null) => (l ? `${l.lat}, ${l.lng}` : "");

/** 可以貼經緯度或 Google Maps 完整網址，也可以用名稱查 */
export function LocationField({ value, name, city, onChange }: { value: LatLng | null; name: string; city: string; onChange: (l: LatLng | null) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const type = (text: string) => {
    setMessage("");
    const parsed = parseLatLng(text);
    if (parsed || !text.trim()) {
      setDraft(null);
      onChange(parsed);
    } else {
      setDraft(text);
    }
  };
  const find = async () => {
    setBusy(true);
    setMessage("");
    try {
      const r = await queryPlace({ name, city, category: "attraction", location: null });
      if (r.location) {
        setDraft(null);
        onChange(r.location);
        setMessage(r.matchedName ? `找到：${r.matchedName}` : "已填入座標");
      } else setMessage("找不到，請貼上 Google Maps 的完整網址");
    } catch {
      setMessage("查詢失敗，請貼上 Google Maps 的完整網址");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="flex items-end gap-2">
        <Field label="位置" className="flex-1">
          <Input value={draft ?? show(value)} placeholder="26.2107, 127.652 或 Google Maps 網址" onChange={(e) => type(e.target.value)} />
        </Field>
        <Button onClick={find} disabled={busy || !name.trim()}><LocateFixed size={16} aria-hidden />{busy ? "查詢中" : "用名稱查"}</Button>
      </div>
      <p className={`mt-1 text-xs ${draft ? "text-bad" : "text-muted"}`} aria-live="polite">
        {draft
          ? /goo\.gl/.test(draft) ? "短網址看不出座標。請在瀏覽器打開它，再複製網址列的完整網址" : "看不懂這個位置，請用「緯度, 經度」或完整網址"
          : message}
      </p>
    </div>
  );
}
