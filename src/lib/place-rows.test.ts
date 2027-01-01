import { describe, expect, it } from "vitest";
import { dropTarget, type PlaceRow } from "./place-rows";

const day = (date: string | null): PlaceRow => ({ kind: "day", id: `day|${date ?? "none"}`, date, count: 0 });
const place = (id: string, date: string | null): PlaceRow => ({ kind: "place", id, date });
const [A, B, C] = ["2027-03-06", "2027-03-07", "2027-03-08"];
const rows = [day(A), place("a1", A), place("a2", A), day(B), day(C), place("c1", C), day(null), place("x", null), place("y", null)];

describe("拖拉地點", () => {
  it("同一天換順序", () => {
    expect(dropTarget(rows, "a2", "a1")).toEqual({ date: A, after: undefined, before: "a1" });
    expect(dropTarget(rows, "a1", "a2")).toEqual({ date: A, after: "a2", before: undefined });
  });
  it("往下拖過標題就換到那天，空的日子也可以", () => {
    expect(dropTarget(rows, "a1", `day|${B}`)).toEqual({ date: B, after: undefined, before: undefined });
    expect(dropTarget(rows, "a1", `day|${C}`)).toEqual({ date: C, after: undefined, before: "c1" });
  });
  it("可以排到取車的前後；拖到飯店下面算當天最後", () => {
    const car = { kind: "event", id: "car", date: A, item: {} } as unknown as PlaceRow;
    const hotel = (id: string) => ({ kind: "hotel", id, date: A }) as unknown as PlaceRow;
    const full = [day(A), hotel("out"), car, place("a1", A), hotel("in"), day(B), place("b1", B)];
    expect(dropTarget(full, "b1", "a1")).toEqual({ date: A, after: "car", before: "a1" });
    expect(dropTarget(full, "b1", "out")).toEqual({ date: A, after: undefined, before: "car" });
    expect(dropTarget(full, "b1", `day|${B}`)).toEqual({ date: A, after: "a1", before: undefined });
  });
  it("從待安排拖進某天、拖回待安排", () => {
    expect(dropTarget(rows, "x", `day|${C}`)).toEqual({ date: B, after: undefined, before: undefined });
    expect(dropTarget(rows, "x", "c1")).toEqual({ date: C, after: undefined, before: "c1" });
    expect(dropTarget(rows, "c1", "x")).toEqual({ date: null, after: "x", before: "y" });
  });
  it("拖到最上面算第一天開頭；原地或待安排內部不變", () => {
    expect(dropTarget(rows, "c1", `day|${A}`)).toEqual({ date: A, after: undefined, before: "a1" });
    expect(dropTarget(rows, "a1", "a1")).toBeNull();
    expect(dropTarget(rows, "x", "y")).toBeNull();
  });
});
