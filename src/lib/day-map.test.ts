import { describe, expect, it } from "vitest";
import { boundsOf, dayStops, fitProjection, LABEL_H, mergeStops, PIN, placeLabels } from "./day-map";
import { makeLookup } from "./geo";
import { SAMPLE_TRIP } from "./sample";
import { buildSchedule } from "./scheduler";

const day = (i: number, trip = SAMPLE_TRIP) => buildSchedule(trip, makeLookup({}, "drive", 0)).days[i];

describe("行程地圖", () => {
  it("早上離開、晚上回到同一間飯店只畫一個圖示，路線會繞回來", () => {
    const { nodes, path } = mergeStops(dayStops(day(2)).stops);
    expect(nodes.filter((n) => n.icon === "hotel")).toHaveLength(1);
    expect(nodes[0].time).toMatch(/^\d\d:\d\d、\d\d:\d\d$/);
    expect(path[0]).toBe(0);
    expect(path.at(-1)).toBe(0);
  });

  it("沒有座標的站不畫，但會計數", () => {
    const trip = { ...SAMPLE_TRIP, places: SAMPLE_TRIP.places.map((p) => (p.id === "p-manza" ? { ...p, location: null } : p)) };
    expect(dayStops(day(2, trip)).missing).toBe(1);
  });

  it.each([
    ["沖繩", [{ lat: 26.7, lng: 128 }, { lat: 26.1, lng: 127.6 }]],
    ["柏林", [{ lat: 52.6, lng: 13.2 }, { lat: 52.4, lng: 13.6 }]],
    ["雪梨（南半球）", [{ lat: -33.7, lng: 151.3 }, { lat: -34, lng: 151 }]],
    ["斐濟（跨換日線）", [{ lat: -17, lng: 179.5 }, { lat: -16.8, lng: -179.8 }]],
    ["只有一站", [{ lat: 25, lng: 121.5 }]],
  ])("%s 的點都落在畫面內，北邊在上", (_, points) => {
    const b = boundsOf(points);
    expect(b[2] - b[0]).toBeLessThan(5);
    const project = fitProjection(b, 800, 500, 60);
    const xy = points.map(project);
    for (const p of xy) {
      expect(p.x).toBeGreaterThanOrEqual(59);
      expect(p.x).toBeLessThanOrEqual(741);
      expect(p.y).toBeGreaterThanOrEqual(59);
      expect(p.y).toBeLessThanOrEqual(441);
    }
    if (points.length > 1) expect(Math.sign(xy[1].y - xy[0].y)).toBe(Math.sign(points[0].lat - points[1].lat));
  });

  it("擠在一起的站會推開，標籤不互相重疊", () => {
    const input = Array.from({ length: 7 }, (_, i) => ({ x: 300 + i * 6, y: 220 + (i % 3) * 5, w: 150 }));
    const out = placeLabels(input, 800, 500);
    const pins = out.map((o, i) => ({ x: input[i].x + o.dx, y: input[i].y + o.dy }));
    const boxes = out.map((o, i) => [input[i].x + o.lx, input[i].y + o.ly]);
    for (let i = 0; i < 7; i++) {
      for (let j = i + 1; j < 7; j++) {
        expect(Math.hypot(pins[i].x - pins[j].x, pins[i].y - pins[j].y)).toBeGreaterThan(2 * PIN);
        const apart = Math.abs(boxes[i][0] - boxes[j][0]) >= 150 || Math.abs(boxes[i][1] - boxes[j][1]) >= LABEL_H;
        expect(apart).toBe(true);
      }
    }
  });
});
