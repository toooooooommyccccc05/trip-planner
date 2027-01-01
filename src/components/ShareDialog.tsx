"use client";

import { useEffect, useRef, useState } from "react";
import { SAMPLE_TRIP } from "@/lib/sample";
import { applyShare, planShare, readHash, type SharePack } from "@/lib/share";
import { setState, updateTrip, useApp } from "@/lib/store";
import { Button } from "./ui";

/** 打開「加到我的行程」連結時，先列出會改什麼，按了才動 */
export function ShareDialog({ onDone }: { onDone: () => void }) {
  const { trip } = useApp();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pack, setPack] = useState<SharePack | null>(null);

  useEffect(() => {
    const check = async () => {
      const found = await readHash(location.hash);
      if (!found) return;
      if (found === "invalid") setState({ notice: { text: "這個連結不完整，請重新複製一次", tone: "error" } });
      else setPack(found);
    };
    void check();
    addEventListener("hashchange", check);
    return () => removeEventListener("hashchange", check);
  }, []);
  useEffect(() => {
    if (pack) dialog.current?.showModal();
  }, [pack]);

  if (!pack) return null;
  const { add, rename } = planShare(trip, pack);
  const nothing = !add.length && !rename.length;
  const close = () => {
    history.replaceState(null, "", location.pathname + location.search);
    setPack(null);
  };
  const apply = () => {
    const label = [add.length && `加入 ${add.length} 個地點`, rename.length && `改好 ${rename.length} 個名稱`].filter(Boolean).join("，");
    updateTrip((t) => applyShare(t, pack), `已${label}`);
    close();
    onDone();
  };

  return (
    <dialog ref={dialog} onCancel={close} aria-labelledby="share-title" className="m-auto max-h-[88dvh] w-[min(30rem,calc(100vw-1rem))] rounded-lg bg-surface p-4 text-ink backdrop:bg-black/50">
      <h2 id="share-title" className="text-lg font-bold">加到「{trip.name || "我的旅程"}」</h2>
      {trip.name === SAMPLE_TRIP.name && (
        <p className="mt-2 rounded-md bg-warn-bg px-3 py-2 text-sm text-warn">這個瀏覽器裡只有示範行程。請複製網址，改用你平常排行程的瀏覽器打開。</p>
      )}
      {nothing && <p className="mt-3">這些都已經在你的行程裡了。</p>}
      {add.length > 0 && (
        <>
          <h3 className="mt-3 text-sm font-bold text-muted">加進待安排</h3>
          <ul className="mt-1 space-y-1">{add.map((p) => <li key={p.id} className="font-bold">{p.name}</li>)}</ul>
        </>
      )}
      {rename.length > 0 && (
        <>
          <h3 className="mt-3 text-sm font-bold text-muted">待安排的名稱換成中文</h3>
          <ul className="mt-1 space-y-2">
            {rename.map((r) => <li key={r.id}><span className="block font-bold">{r.to}</span><span className="block text-sm text-muted">{r.from}</span></li>)}
          </ul>
        </>
      )}
      {!nothing && <p className="mt-3 text-sm text-muted">已經排好日期的行程不會動。</p>}
      <div className="mt-4 flex justify-end gap-2">
        <Button onClick={close}>{nothing ? "關閉" : "先不要"}</Button>
        {!nothing && <Button tone="primary" onClick={apply}>加進去</Button>}
      </div>
    </dialog>
  );
}
