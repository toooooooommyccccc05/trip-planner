"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * 捲動清單時，找出目前讀到哪一站，讓地圖跟著標示。
 * 判斷線會隨捲動進度往下移，這樣最後幾站捲不到頂端也輪得到。
 */
export function useActiveStop(date: string) {
  const [state, setState] = useState<{ date: string; id: string | null }>({ date, id: null });
  const pausedUntil = useRef(0);
  const set = useCallback((id: string | null) => setState((s) => (s.id === id && s.date === date ? s : { date, id })), [date]);

  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      if (performance.now() < pausedUntil.current) return;
      const stops = [...document.querySelectorAll<HTMLElement>("[data-stop]")];
      if (!stops.length || stops[0].offsetParent === null) return;
      const top = parseFloat(getComputedStyle(stops[0]).scrollMarginTop) || 0;
      const max = document.documentElement.scrollHeight - innerHeight;
      const line = top + 24 + (max > 0 ? Math.min(1, scrollY / max) : 0) * (innerHeight - top - 48);
      const passed = stops.filter((s) => s.getBoundingClientRect().top <= line);
      set((passed.at(-1) ?? null)?.dataset.stop ?? null);
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(read);
    };
    addEventListener("scroll", onScroll, { passive: true });
    return () => {
      removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [set]);

  /** 從地圖點選：捲到那一站，捲動途中不要被中間的站搶走標示 */
  const jump = useCallback((id: string) => {
    pausedUntil.current = performance.now() + 900;
    set(id);
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.querySelector(`[data-stop="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
  }, [set]);

  return { active: state.date === date ? state.id : null, setActive: set, jump };
}
