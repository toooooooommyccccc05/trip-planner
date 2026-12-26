import type { LatLng, TravelLookup, TravelMode, TravelTime } from "@/types";

export function haversineKm(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 直線距離 → 道路距離 → 時間。短程多在市區所以車速低，長程會走快速道路。 */
export function estimateTravel(a: LatLng, b: LatLng, mode: TravelMode): TravelTime {
  const straight = haversineKm(a, b);
  if (straight < 0.05) return { minutes: 0, km: 0, source: "estimate" };
  const km = straight * 1.35;
  const speed =
    mode === "drive" ? (km < 5 ? 22 : km < 20 ? 32 : 48) : km < 5 ? 14 : km < 20 ? 22 : 35;
  const fixed = mode === "drive" ? 4 : 10; // 停車／等車
  return { minutes: Math.round((km / speed) * 60 + fixed), km, source: "estimate" };
}

/** 任一點沒有座標時的保守假設 */
export const UNKNOWN_LEG: TravelTime = { minutes: 25, km: 0, source: "unknown" };

export function pointKey(p: LatLng): string {
  return `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
}

export function pairKey(a: LatLng, b: LatLng, mode: TravelMode): string {
  return `${mode}|${pointKey(a)}|${pointKey(b)}`;
}

/** 有查到的車程就用查到的，否則用估算 */
export function makeLookup(
  cache: Record<string, TravelTime>,
  mode: TravelMode,
  bufferPct: number,
): TravelLookup {
  return (from, to) => {
    if (!from || !to) return UNKNOWN_LEG;
    if (pointKey(from) === pointKey(to)) return { minutes: 0, km: 0, source: "estimate" };
    const base = cache[pairKey(from, to, mode)] ?? estimateTravel(from, to, mode);
    return { ...base, minutes: Math.round(base.minutes * (1 + bufferPct / 100)) };
  };
}

function valid(lat: number, lng: number): LatLng | null {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
    ? { lat, lng }
    : null;
}

/** 從 Google Maps 長網址或「26.44, 127.71」取出座標 */
export function parseLatLng(text: string): LatLng | null {
  const plain = text.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,，]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (plain) return valid(Number(plain[1]), Number(plain[2]));
  let s = text;
  try {
    s = decodeURIComponent(text);
  } catch {
    // 不是合法的編碼就用原文
  }
  // !3d!4d 是地點本身，@ 只是畫面中心，所以優先用前者
  const m =
    s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/) ??
    s.match(/[?&](?:q|query|ll|destination)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/) ??
    s.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  return m ? valid(Number(m[1]), Number(m[2])) : null;
}

/** 從 Google Maps 長網址取出店名 */
export function parseMapsName(url: string): string | null {
  const m = url.match(/\/maps\/place\/([^/@?]+)/);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1].replace(/\+/g, " "));
  } catch {
    return null;
  }
}
