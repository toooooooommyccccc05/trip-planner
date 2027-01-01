/**
 * 「加到我的行程」連結：資料放在網址 # 後面，不會送到伺服器。
 * 只新增地點、替還在待安排的地點換名稱，不會動到其他內容。
 */
import { z } from "zod";
import type { Place, Trip } from "@/types";
import { PlaceSchema } from "./storage";

const Pack = z.object({
  add: z.array(PlaceSchema).max(50).default([]),
  /** from 是目前的名稱，改名後會留作原文店名 */
  rename: z.array(z.object({ from: z.string().min(1).max(120), to: z.string().trim().min(1).max(120) })).max(200).default([]),
});
export type SharePack = z.infer<typeof Pack>;

const PREFIX = "#add=";

async function pipe(bytes: BlobPart, stream: GenericTransformStream): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

export async function packHash(pack: SharePack): Promise<string> {
  const bytes = await pipe(JSON.stringify(pack), new CompressionStream("deflate-raw"));
  return PREFIX + btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 不是這種連結時回傳 null；內容壞掉時回傳 "invalid" */
export async function readHash(hash: string): Promise<SharePack | "invalid" | null> {
  if (!hash.startsWith(PREFIX)) return null;
  try {
    const raw = atob(hash.slice(PREFIX.length).replace(/-/g, "+").replace(/_/g, "/"));
    const json = new TextDecoder().decode(await pipe(Uint8Array.from(raw, (c) => c.charCodeAt(0)), new DecompressionStream("deflate-raw")));
    return Pack.parse(JSON.parse(json));
  } catch {
    return "invalid";
  }
}

/** 對照目前的行程，算出真正會發生的變更；重複打開同一個連結不會重複加入 */
export function planShare(trip: Trip, pack: SharePack): { add: Place[]; rename: { id: string; from: string; to: string }[] } {
  const names = new Set(trip.places.flatMap((p) => [p.name, p.originalName ?? p.name]));
  const ids = new Set([...trip.places, ...trip.anchors].map((x) => x.id));
  const scheduled = new Set(Object.values(trip.plan).flat());
  return {
    add: pack.add.filter((p) => !ids.has(p.id) && !names.has(p.name) && !names.has(p.originalName ?? p.name)),
    rename: trip.places.flatMap((p) => {
      const to = scheduled.has(p.id) ? undefined : pack.rename.find((r) => r.from === p.name)?.to;
      return to && to !== p.name ? [{ id: p.id, from: p.name, to }] : [];
    }),
  };
}

export function applyShare(trip: Trip, pack: SharePack): Trip {
  const { add, rename } = planShare(trip, pack);
  const to = new Map(rename.map((r) => [r.id, r.to]));
  return {
    ...trip,
    places: [...trip.places.map((p) => (to.has(p.id) ? { ...p, name: to.get(p.id)!, originalName: p.originalName ?? p.name } : p)), ...add],
  };
}
