import type { BusinessStatus, Category, DateStr, Interval, LatLng, OpeningHours, PlaceCheck } from "@/types";
import { addDays, todayIn, weekday } from "../time";
import { assumedHours, mockPlace } from "./mock";

export interface PlaceQuery {
  name: string;
  city: string;
  category: Category;
  timezone: string;
  near?: LatLng | null;
}

interface GPoint {
  day: number;
  hour?: number;
  minute?: number;
  date?: { year: number; month: number; day: number };
}
export interface GHours {
  periods?: { open?: GPoint; close?: GPoint }[];
  specialDays?: { date?: { year: number; month: number; day: number } }[];
}
interface GPlace {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  regularOpeningHours?: GHours;
  currentOpeningHours?: GHours;
  googleMapsUri?: string;
  businessStatus?: string;
}

const FIELDS = [
  "id", "displayName", "formattedAddress", "location", "regularOpeningHours",
  "currentOpeningHours", "googleMapsUri", "businessStatus",
].map((f) => `places.${f}`).join(",");

const STATUS: Record<string, BusinessStatus> = {
  OPERATIONAL: "operational",
  CLOSED_TEMPORARILY: "closed_temporarily",
  CLOSED_PERMANENTLY: "closed_permanently",
};

const mins = (p: GPoint) => (p.hour ?? 0) * 60 + (p.minute ?? 0);
const iso = (d: { year: number; month: number; day: number }) =>
  `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;

/** 把一段營業時間寫進各天；連續超過 24 小時的會在午夜切開 */
function addPeriod(put: (dayOffset: number, i: Interval) => void, open: number, close: number) {
  if (close - open <= 1440) return put(0, { open, close });
  put(0, { open, close: 1440 });
  let day = 1;
  for (; close - day * 1440 > 1440; day++) put(day, { open: 0, close: 1440 });
  put(day, { open: 0, close: close - day * 1440 });
}

export function parseGoogleHours(
  regular: GHours | undefined,
  current: GHours | undefined,
  today: DateStr,
): OpeningHours | null {
  if (!regular?.periods) return null;
  const weekly: Interval[][] = Array.from({ length: 7 }, () => []);
  for (const { open, close } of regular.periods) {
    if (!open) continue;
    if (!close) {
      weekly.forEach((_, d) => (weekly[d] = [{ open: 0, close: 1440 }])); // Google 用「沒有 close」表示 24 小時
      break;
    }
    let end = mins(close) + ((close.day - open.day + 7) % 7) * 1440;
    if (end <= mins(open)) end += 7 * 1440;
    addPeriod((o, i) => weekly[(open.day + o) % 7].push(i), mins(open), end);
  }
  weekly.forEach((d) => d.sort((a, b) => a.open - b.open));

  // 特別營業日只取 Google 有標記的日期；其他日子用一般時段，避免 7 天窗口邊緣被截斷
  const overrides: Record<DateStr, Interval[]> = {};
  for (const s of current?.specialDays ?? []) if (s.date) overrides[iso(s.date)] = [];
  for (const { open, close } of current?.periods ?? []) {
    if (!open) continue;
    const date = open.date ? iso(open.date) : addDays(today, (open.day - weekday(today) + 7) % 7);
    if (!overrides[date]) continue;
    const end = close ? mins(close) + ((close.day - open.day + 7) % 7) * 1440 : 1440;
    overrides[date].push({ open: mins(open), close: end <= mins(open) ? end + 1440 : end });
  }
  return {
    source: "google",
    weekly,
    ...(Object.keys(overrides).length ? { overrides } : {}),
    checkedAt: new Date().toISOString(),
  };
}

async function googlePlace(q: PlaceQuery, key: string): Promise<PlaceCheck> {
  const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELDS },
    body: JSON.stringify({
      textQuery: `${q.name} ${q.city}`.trim(),
      languageCode: "zh-TW",
      pageSize: 1,
      ...(q.near
        ? { locationBias: { circle: { center: { latitude: q.near.lat, longitude: q.near.lng }, radius: 3000 } } }
        : {}),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Google Places 回應 ${res.status}`);
  const place = ((await res.json()) as { places?: GPlace[] }).places?.[0];
  if (!place) return { found: false, source: "none", location: null, hours: null, message: "Google 找不到這個地點，請補上城市或改用店家原文名稱" };
  return {
    found: true,
    source: "google",
    googlePlaceId: place.id,
    matchedName: place.displayName?.text,
    address: place.formattedAddress,
    mapsUrl: place.googleMapsUri,
    location: place.location ? { lat: place.location.latitude, lng: place.location.longitude } : null,
    businessStatus: STATUS[place.businessStatus ?? ""],
    hours: parseGoogleHours(place.regularOpeningHours, place.currentOpeningHours, todayIn(q.timezone)),
  };
}

/** 沒有 Google 金鑰時用 OpenStreetMap 找座標（免費，每秒最多 1 次） */
async function osmLocation(q: PlaceQuery): Promise<{ location: LatLng; name: string } | null> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.search = new URLSearchParams({ q: `${q.name} ${q.city}`.trim(), format: "jsonv2", limit: "1" }).toString();
  const res = await fetch(url, {
    headers: typeof window === "undefined" ? { "User-Agent": "trip-planner/1.0" } : {},
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) return null;
  const hit = ((await res.json()) as { lat: string; lon: string; display_name: string }[])[0];
  return hit ? { location: { lat: Number(hit.lat), lng: Number(hit.lon) }, name: hit.display_name } : null;
}

export async function checkPlace(q: PlaceQuery, key: string | undefined): Promise<PlaceCheck> {
  const mock = mockPlace(q.name);
  if (mock) return mock;
  if (key) return googlePlace(q, key);
  const osm = q.near ? null : await osmLocation(q).catch(() => null);
  return {
    found: osm !== null || Boolean(q.near),
    source: "assumed",
    location: osm?.location ?? q.near ?? null,
    matchedName: osm?.name,
    hours: assumedHours(q.category),
    message: osm || q.near
      ? "沒有 Google 金鑰，營業時間先用假設值，請自行填寫"
      : "找不到座標。可以貼上 Google Maps 的完整網址，或直接輸入經緯度",
  };
}
