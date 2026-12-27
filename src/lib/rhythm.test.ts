import { describe, expect, it } from "vitest";
import { makeLookup } from "./geo";
import { dayBlocks, timeAxis } from "./rhythm";
import { SAMPLE_TRIP } from "./sample";
import { autoSchedule, buildSchedule } from "./scheduler";

const travel = makeLookup({}, "drive", 0);
const { days } = buildSchedule({ ...SAMPLE_TRIP, plan: autoSchedule(SAMPLE_TRIP, travel) }, travel);

describe("整趟時間表", () => {
  it("色塊依時間排列、不重疊，編號與清單順序相同", () => {
    for (const day of days) {
      const blocks = dayBlocks(day);
      for (let i = 1; i < blocks.length; i++) expect(blocks[i].from).toBeGreaterThanOrEqual(blocks[i - 1].to);
      const places = blocks.filter((b) => b.kind === "place");
      expect(places.map((b) => b.id)).toEqual(day.items.filter((i) => i.type === "place").map((i) => i.id));
      expect(places.map((b) => b.number)).toEqual(places.map((_, i) => i + 1));
    }
  });

  it("時間軸包住所有色塊，空行程也有合理範圍", () => {
    const rows = days.map(dayBlocks);
    const axis = timeAxis(rows);
    for (const b of rows.flat()) {
      expect(b.from).toBeGreaterThanOrEqual(axis.from);
      expect(b.to).toBeLessThanOrEqual(axis.to);
    }
    expect(timeAxis([])).toMatchObject({ from: 540, to: 1260 });
  });
});
