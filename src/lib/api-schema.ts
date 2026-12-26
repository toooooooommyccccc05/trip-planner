import { z } from "zod";
import { isValidTimezone } from "./time";

export const latLng = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
export const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => {
  const t = new Date(`${d}T12:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().startsWith(d);
}, "日期不存在");
export const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const timezone = z.string().max(64).refine(isValidTimezone, "時區不存在");
export const category = z.enum(["restaurant", "attraction", "shopping"]);
export const travelMode = z.enum(["drive", "transit"]);

export const PlaceBody = z.object({
  name: z.string().trim().min(1).max(120),
  city: z.string().trim().max(80),
  category,
  timezone,
  near: latLng.nullish(),
  force: z.boolean().optional(),
});
export const ClosureBody = z.object({
  name: z.string().trim().min(1).max(120),
  city: z.string().trim().max(80),
  date: dateStr,
  address: z.string().max(300).optional(),
  force: z.boolean().optional(),
});
export const TravelBody = z.object({
  origins: z.array(latLng).min(1).max(100),
  destinations: z.array(latLng).min(1).max(100),
  mode: travelMode,
  departureTime: z.iso.datetime().optional(),
});
