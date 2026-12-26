import type { LatLng, TravelMode, TravelTime } from "@/types";
import { pairKey } from "../geo";

export interface TravelQuery {
  origins: LatLng[];
  destinations: LatLng[];
  mode: TravelMode;
  /** 大眾運輸要用的出發時間（ISO） */
  departureTime?: string;
}
export type TravelResult = Record<string, TravelTime>;

function chunk<T>(list: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
}

const waypoint = (p: LatLng) => ({ waypoint: { location: { latLng: { latitude: p.lat, longitude: p.lng } } } });

async function googleMatrix(q: TravelQuery, key: string): Promise<TravelResult> {
  const out: TravelResult = {};
  // 上限：一般 625 格，大眾運輸 100 格
  const size = q.mode === "transit" ? 10 : 25;
  for (const origins of chunk(q.origins, size)) {
    for (const destinations of chunk(q.destinations, size)) {
      const res = await fetch("https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": key,
          "X-Goog-FieldMask": "originIndex,destinationIndex,status,condition,duration,distanceMeters",
        },
        body: JSON.stringify({
          origins: origins.map(waypoint),
          destinations: destinations.map(waypoint),
          travelMode: q.mode === "drive" ? "DRIVE" : "TRANSIT",
          // 不看即時路況：旅程多半在幾週後，而且比較便宜；塞車用行程設定的加成處理
          ...(q.mode === "drive" ? { routingPreference: "TRAFFIC_UNAWARE" } : {}),
          ...(q.mode === "transit" && q.departureTime ? { departureTime: q.departureTime } : {}),
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`Google Routes 回應 ${res.status}`);
      const rows = (await res.json()) as {
        originIndex?: number; destinationIndex?: number; condition?: string; duration?: string; distanceMeters?: number;
      }[];
      for (const r of rows) {
        if (r.condition !== "ROUTE_EXISTS" || !r.duration) continue; // 缺的格子由排程器估算
        out[pairKey(origins[r.originIndex ?? 0], destinations[r.destinationIndex ?? 0], q.mode)] = {
          minutes: Math.ceil(parseFloat(r.duration) / 60),
          km: (r.distanceMeters ?? 0) / 1000,
          source: "google",
        };
      }
    }
  }
  return out;
}

/** OSRM 公開伺服器：免費、只有開車、沒有路況 */
async function osrmMatrix(q: TravelQuery): Promise<TravelResult> {
  const out: TravelResult = {};
  for (const origins of chunk(q.origins, 40)) {
    for (const destinations of chunk(q.destinations, 40)) {
      const coords = [...origins, ...destinations].map((p) => `${p.lng},${p.lat}`).join(";");
      const src = origins.map((_, i) => i).join(";");
      const dst = destinations.map((_, i) => i + origins.length).join(";");
      const res = await fetch(
        `https://router.project-osrm.org/table/v1/driving/${coords}?sources=${src}&destinations=${dst}&annotations=duration,distance`,
        { signal: AbortSignal.timeout(12_000) },
      );
      if (!res.ok) throw new Error(`OSRM 回應 ${res.status}`);
      const data = (await res.json()) as { durations: (number | null)[][]; distances: (number | null)[][] };
      origins.forEach((o, i) =>
        destinations.forEach((d, j) => {
          const sec = data.durations[i][j];
          if (sec === null) return;
          out[pairKey(o, d, "drive")] = { minutes: Math.ceil(sec / 60), km: (data.distances[i][j] ?? 0) / 1000, source: "osrm" };
        }),
      );
    }
  }
  return out;
}

/** Google → OSRM → 空物件（由排程器用直線距離估算）。永遠不會丟出錯誤。 */
export async function travelTimes(q: TravelQuery, key: string | undefined): Promise<{ times: TravelResult; warning?: string }> {
  let warning: string | undefined;
  if (key) {
    try {
      return { times: await googleMatrix(q, key) };
    } catch (e) {
      warning = `${e instanceof Error ? e.message : "Google Routes 失敗"}，改用備援車程`;
    }
  }
  if (q.mode === "drive") {
    try {
      return { times: await osrmMatrix(q), warning };
    } catch {
      return { times: {}, warning: warning ?? "查不到實際車程，先用直線距離估算" };
    }
  }
  return { times: {}, warning: warning ?? "大眾運輸沒有免費的查詢來源，先用直線距離估算" };
}
