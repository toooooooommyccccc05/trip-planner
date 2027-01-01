/**
 * 「加到我的行程」連結。內容加密後放在 public/packs，金鑰只在網址 # 後面，不會送到伺服器。
 * 用 scripts/make-pack.mjs 產生。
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

/** #add=檔名.金鑰 */
const LINK = /^#add=([a-z0-9-]+)\.([\w-]{22})$/;

const fetchPack = async (id: string): Promise<ArrayBuffer> => {
  const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/packs/${id}.bin`);
  if (!res.ok) throw new Error(`讀不到檔案（${res.status}）`);
  return res.arrayBuffer();
};

/** 不是這種連結時回傳 null；讀不到或打不開時回傳 "invalid" */
export async function readHash(hash: string, load = fetchPack): Promise<SharePack | "invalid" | null> {
  if (!hash.startsWith("#add=")) return null;
  try {
    const [, id, secret] = LINK.exec(hash)!;
    const raw = Uint8Array.from(atob(secret.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
    const file = await load(id);
    const json = await crypto.subtle.decrypt({ name: "AES-GCM", iv: file.slice(0, 12) }, key, file.slice(12));
    return Pack.parse(JSON.parse(new TextDecoder().decode(json)));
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
