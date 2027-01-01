import type { LatLng, Place, TravelMode } from "@/types";
import type { DaySchedule } from "./scheduler";

interface Stop {
  text: string;
  placeId?: string;
}

function toStop(label: string, city: string, location: LatLng | null, placeId?: string): Stop {
  if (placeId) return { text: `${label} ${city}`.trim(), placeId };
  return { text: location ? `${location.lat},${location.lng}` : `${label} ${city}`.trim() };
}

/** 搜尋和導航用的名稱：有原文店名就用原文 */
export const searchName = (p: Pick<Place, "name" | "originalName">) => p.originalName || p.name;

export function mapsSearchUrl(p: Pick<Place, "name" | "originalName" | "city" | "mapsUrl" | "googlePlaceId">): string {
  if (p.mapsUrl) return p.mapsUrl;
  const q = new URLSearchParams({ api: "1", query: `${searchName(p)} ${p.city}`.trim() });
  if (p.googlePlaceId) q.set("query_place_id", p.googlePlaceId);
  return `https://www.google.com/maps/search/?${q}`;
}

export function navigateUrl(label: string, city: string, location: LatLng | null, mode: TravelMode, placeId?: string): string {
  const s = toStop(label, city, location, placeId);
  const q = new URLSearchParams({ api: "1", destination: s.text, travelmode: mode === "drive" ? "driving" : "transit" });
  if (s.placeId) q.set("destination_place_id", s.placeId);
  return `https://www.google.com/maps/dir/?${q}`;
}

/** 站內搜尋要登入才看得到，所以改用 Google 搜尋限定網站 */
export function socialUrl(site: "instagram.com" | "facebook.com", p: Pick<Place, "name" | "originalName" | "city" | "url">): string {
  if (p.url.includes(site)) return p.url;
  return `https://www.google.com/search?${new URLSearchParams({ q: `site:${site} "${searchName(p)}" ${p.city}`.trim() })}`;
}

/** 路線網址最多 1 起點 + 9 中途點 + 1 終點，超過就分段；前一段的終點是下一段的起點 */
const MAX_STOPS = 11;

export function dayRouteUrls(day: DaySchedule, mode: TravelMode): string[] {
  const stops: Stop[] = [];
  const { startHotel, endHotel } = day.context;
  if (startHotel && day.items.length) stops.push(toStop(startHotel.label, "", startHotel.location));
  for (const i of day.items) {
    stops.push(
      i.type === "place"
        ? toStop(searchName(i.place), i.place.city, i.place.location, i.place.googlePlaceId)
        : toStop(i.event.label, "", i.event.location),
    );
  }
  if (endHotel && day.hotelArrival) stops.push(toStop(endHotel.label, "", endHotel.location));
  const route = stops.filter((s, i) => i === 0 || s.text !== stops[i - 1].text);
  if (route.length < 2) return [];

  // Google 的大眾運輸路線不支援中途點，只能一段一段開
  const size = mode === "transit" ? 2 : MAX_STOPS;
  const urls: string[] = [];
  for (let i = 0; i < route.length - 1; i += size - 1) {
    const part = route.slice(i, i + size);
    const [origin, dest, mid] = [part[0], part[part.length - 1], part.slice(1, -1)];
    const q = new URLSearchParams({
      api: "1", origin: origin.text, destination: dest.text, travelmode: mode === "drive" ? "driving" : "transit",
    });
    if (origin.placeId) q.set("origin_place_id", origin.placeId);
    if (dest.placeId) q.set("destination_place_id", dest.placeId);
    if (mid.length) q.set("waypoints", mid.map((s) => s.text).join("|"));
    if (mid.length && mid.every((s) => s.placeId)) q.set("waypoint_place_ids", mid.map((s) => s.placeId).join("|"));
    urls.push(`https://www.google.com/maps/dir/?${q}`);
  }
  return urls;
}
