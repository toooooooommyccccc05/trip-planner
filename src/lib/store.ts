"use client";

import { useSyncExternalStore } from "react";
import type { Capabilities, TravelTime, Trip } from "@/types";
import { SAMPLE_TRIP } from "./sample";
import { prune, TripSchema } from "./storage";

export interface Keys {
  maps: string;
  gemini: string;
  model: string;
  accessCode: string;
}

export interface AppState {
  trip: Trip;
  travel: Record<string, TravelTime>;
  keys: Keys;
  capabilities: Capabilities;
  /** 可復原的上一版 */
  undo: { label: string; trip: Trip } | null;
  notice: { text: string; tone: "info" | "error" } | null;
  busy: string | null;
  saveError: boolean;
}

const KEY = { trip: "trip-planner:trip", travel: "trip-planner:travel", keys: "trip-planner:keys" };
export const IS_STATIC = process.env.NEXT_PUBLIC_STATIC === "1";

const initial: AppState = {
  trip: SAMPLE_TRIP,
  travel: {},
  keys: { maps: "", gemini: "", model: "", accessCode: "" },
  capabilities: { places: false, routes: false, gemini: false },
  undo: null,
  notice: null,
  busy: null,
  saveError: false,
};

let state = initial;
let loaded = false;
const listeners = new Set<() => void>();

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function capabilitiesFromKeys(k: Keys): Capabilities {
  return { places: Boolean(k.maps), routes: Boolean(k.maps), gemini: Boolean(k.gemini) };
}

function load() {
  loaded = true;
  const raw = read(KEY.trip);
  const saved = TripSchema.safeParse(raw);
  const keys = { ...initial.keys, ...(read(KEY.keys) as Partial<Keys> | null) };
  let notice: AppState["notice"] = null;
  if (raw && !saved.success) {
    // 讀不懂的舊資料先備份，不要直接被示範行程蓋掉
    localStorage.setItem(`${KEY.trip}:backup`, JSON.stringify(raw));
    notice = { text: "上次的存檔讀不出來，已改用示範行程，原檔另存在瀏覽器裡", tone: "error" };
  }
  state = {
    ...state,
    trip: saved.success ? saved.data : SAMPLE_TRIP,
    travel: (read(KEY.travel) as AppState["travel"] | null) ?? {},
    keys,
    capabilities: IS_STATIC ? capabilitiesFromKeys(keys) : state.capabilities,
    notice,
  };
}

function emit() {
  for (const l of listeners) l();
}

function save(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // 私密瀏覽或空間已滿
  }
}

export function getState(): AppState {
  return state;
}

export function setState(patch: Partial<AppState>) {
  const next = { ...state, ...patch };
  if (patch.trip) next.saveError = !save(KEY.trip, next.trip);
  if (patch.travel) save(KEY.travel, next.travel);
  if (patch.keys) {
    save(KEY.keys, next.keys);
    if (IS_STATIC) next.capabilities = capabilitiesFromKeys(next.keys);
  }
  state = next;
  emit();
}

/** undoLabel 有值時，這次修改可以按「復原」退回 */
export function updateTrip(change: (t: Trip) => Trip, undoLabel?: string) {
  const before = state.trip;
  setState({
    trip: prune(change(before)),
    undo: undoLabel ? { label: undoLabel, trip: before } : null,
    ...(undoLabel ? { notice: null } : {}),
  });
}

export function undo() {
  if (state.undo) setState({ trip: state.undo.trip, undo: null });
}

function subscribe(listener: () => void) {
  if (!loaded) {
    load();
    queueMicrotask(emit);
  }
  listeners.add(listener);
  // 同一個行程開在兩個分頁時保持同步，避免互相覆蓋
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY.trip) return;
    const saved = TripSchema.safeParse(read(KEY.trip));
    if (saved.success) {
      state = { ...state, trip: saved.data, undo: null };
      emit();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useApp(): AppState {
  return useSyncExternalStore(subscribe, getState, () => initial);
}

export function useReady(): boolean {
  return useSyncExternalStore(subscribe, () => loaded, () => false);
}

export function newId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`;
}
