import { sealPack } from "../../scripts/make-pack.mjs";
import { describe, expect, it } from "vitest";
import type { Trip } from "@/types";
import { navigateUrl, mapsSearchUrl } from "./links";
import { SAMPLE_TRIP } from "./sample";
import { applyShare, planShare, readHash, type SharePack } from "./share";
import { TripSchema } from "./storage";

const [a, b, c] = SAMPLE_TRIP.places;
const trip: Trip = { ...SAMPLE_TRIP, places: [a, b], plan: { [SAMPLE_TRIP.startDate]: [a.id] } };
const pack: SharePack = { add: [{ ...c, id: "new", name: "新地點（特色）", originalName: "新しい店" }], rename: [{ from: a.name, to: "甲" }, { from: b.name, to: "乙（特色）" }] };

describe("加到我的行程", () => {
  it("有正確金鑰才讀得到，壞掉的連結認得出來", async () => {
    const { file, key } = sealPack(pack);
    const load = async () => new Uint8Array(file).buffer;
    expect(await readHash(`#add=demo.${key}`, load)).toEqual(pack);
    expect(await readHash(`#add=demo.${sealPack(pack).key}`, load)).toBe("invalid");
    expect(await readHash("#add=demo", load)).toBe("invalid");
    expect(await readHash("#stop-1", load)).toBeNull();
  });
  it("只新增和替待安排的改名，已排的與順序都不動", () => {
    const next = applyShare(trip, pack);
    expect(next.places.map((p) => p.name)).toEqual([a.name, "乙（特色）", "新地點（特色）"]);
    expect(next.places[1].originalName).toBe(b.name);
    expect({ ...next, places: [] }).toEqual({ ...trip, places: [] });
    expect(TripSchema.safeParse(next).success).toBe(true);
  });
  it("再開一次連結不會重複", () => {
    expect(planShare(applyShare(trip, pack), pack)).toEqual({ add: [], rename: [] });
  });
  it("搜尋用原文店名", () => {
    const p = applyShare(trip, pack).places[2];
    expect(decodeURIComponent(mapsSearchUrl(p))).toContain("新しい店");
    expect(navigateUrl(p.name, "", { lat: 1, lng: 2 }, "drive")).toContain("1%2C2");
  });
});
