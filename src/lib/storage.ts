import { z } from "zod";
import type { DateStr, Trip } from "@/types";
import { category, dateStr, latLng, timeStr, timezone, travelMode } from "./api-schema";
import { diffDays } from "./time";

const id = z.string().min(1).max(80);
/** 空字串或 http(s)；擋掉 javascript: 之類的網址 */
const webUrl = z.string().max(2000).refine((u) => u === "" || /^https?:\/\//i.test(u), "網址要用 http 或 https 開頭");
const interval = z.object({ open: z.number().min(0).max(1440), close: z.number().min(0).max(2880) });
const hours = z.object({
  source: z.enum(["google", "manual", "mock", "assumed"]),
  weekly: z.array(z.array(interval).max(6)).length(7),
  overrides: z.record(dateStr, z.array(interval).max(6)).optional(),
  checkedAt: z.string().optional(),
});
const text = z.string().max(500).default("");
const buffer = z.number().int().min(0).max(600);

export const PlaceSchema = z.object({
  id,
  name: z.string().trim().min(1).max(120),
  originalName: z.string().trim().max(120).optional(),
  city: z.string().max(80).default(""),
  category,
  stayMin: z.number().int().min(5).max(1440),
  slot: z.enum(["any", "breakfast", "lunch", "dinner"]).default("any"),
  url: webUrl.default(""),
  note: text,
  location: latLng.nullable().default(null),
  address: z.string().max(300).optional(),
  googlePlaceId: z.string().max(300).optional(),
  mapsUrl: webUrl.optional(),
  hours: hours.nullable().default(null),
  businessStatus: z.enum(["operational", "closed_temporarily", "closed_permanently"]).optional(),
  lastOrderMin: z.number().int().min(0).max(240).optional(),
  fixedDate: dateStr.optional(),
  reservedTime: timeStr.optional(),
});
const anchorBase = { id, label: z.string().max(120), location: latLng.nullable().default(null), note: text };
const anchor = z.discriminatedUnion("kind", [
  z.object({ ...anchorBase, kind: z.literal("flight"), direction: z.enum(["arrive", "depart"]), date: dateStr, time: timeStr, bufferMin: buffer }),
  z.object({ ...anchorBase, kind: z.literal("car"), action: z.enum(["pickup", "return"]), date: dateStr, time: timeStr, bufferMin: buffer }),
  z.object({ ...anchorBase, kind: z.literal("hotel"), checkInDate: dateStr, checkInTime: timeStr, checkInUntil: timeStr.optional(), checkOutDate: dateStr, checkOutTime: timeStr }),
]);
const closure = z.object({
  status: z.enum(["open", "closed", "suspected_closure", "unknown"]),
  summary: z.string().max(600),
  confidence: z.enum(["high", "medium", "low"]),
  sources: z.array(z.object({ title: z.string().max(300), url: webUrl })).max(10),
  origin: z.enum(["gemini", "mock", "none"]),
  checkedAt: z.string(),
  queries: z.array(z.string()).max(10).optional(),
});

export const TripSchema = z
  .object({
    version: z.literal(1),
    name: z.string().max(120),
    startDate: dateStr,
    endDate: dateStr,
    timezone,
    mode: travelMode,
    dayStart: timeStr,
    dayEnd: timeStr,
    travelBufferPct: z.number().min(0).max(100),
    anchors: z.array(anchor).max(60),
    places: z.array(PlaceSchema).max(200),
    plan: z.record(dateStr, z.array(id).max(200)).default({}),
    closures: z.record(z.string(), closure).default({}),
    confirmed: z.record(z.string(), z.boolean()).default({}),
  })
  .refine((t) => t.startDate <= t.endDate && diffDays(t.startDate, t.endDate) < 60, "旅程日期不正確（最長 60 天）")
  .refine((t) => {
    const ids = [...t.places, ...t.anchors].map((x) => x.id);
    return new Set(ids).size === ids.length;
  }, "有重複的項目編號");

export function exportTrip(trip: Trip): string {
  // 只有行程本身；金鑰與通行碼不在 Trip 裡，不會被匯出
  return JSON.stringify({ app: "trip-planner", exportedAt: new Date().toISOString(), trip }, null, 2);
}

export function importTrip(json: string): { ok: true; trip: Trip } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, error: "這不是有效的 JSON 檔案" };
  }
  const body = raw && typeof raw === "object" && "trip" in raw ? raw.trip : raw;
  const parsed = TripSchema.safeParse(body);
  if (parsed.success) return { ok: true, trip: parsed.data };
  const issue = parsed.error.issues[0];
  return { ok: false, error: `檔案內容不符：${issue.path.join(".") || "行程"} ${issue.message}` };
}

/** 縮短日期或刪除地點後，清掉用不到的資料 */
export function prune(trip: Trip): Trip {
  const alive = new Set(trip.places.map((p) => p.id));
  const keep = (key: string) => alive.has(key.split("|")[0]);
  const inRange = (d: DateStr) => d >= trip.startDate && d <= trip.endDate;
  return {
    ...trip,
    plan: Object.fromEntries(Object.entries(trip.plan).filter(([d]) => inRange(d))),
    closures: Object.fromEntries(Object.entries(trip.closures).filter(([k]) => keep(k))),
    confirmed: Object.fromEntries(Object.entries(trip.confirmed).filter(([k]) => keep(k))),
  };
}
