import type { StyleSpecification } from "maplibre-gl";

/** OpenFreeMap：全世界的向量底圖，免費、不用金鑰 */
export function mapStyle(dark: boolean): StyleSpecification {
  const c = dark
    ? { sea: "#0a3a45", land: "#3d3a22", green: "#33401f", road: "#6b6440", major: "#8f8350", border: "#b9a86a", text: "#f4eccb", halo: "#22200f" }
    : { sea: "#35b6ba", land: "#ffe9ab", green: "#e3e59a", road: "#fff8df", major: "#f2bf52", border: "#a98434", text: "#5a4a1c", halo: "#fff3cf" };
  const src = { source: "omt" as const };
  // 有繁中就用繁中，其次中文，再來是拉丁字母，最後才用當地文字
  const name: ["coalesce", ...["get", string][]] = ["coalesce", ["get", "name:zh-Hant"], ["get", "name:zh"], ["get", "name:latin"], ["get", "name"]];
  return {
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: { omt: { type: "vector", url: "https://tiles.openfreemap.org/planet" } },
    layers: [
      { id: "land", type: "background", paint: { "background-color": c.land } },
      { id: "green", type: "fill", ...src, "source-layer": "landcover", filter: ["in", ["get", "class"], ["literal", ["wood", "grass"]]], paint: { "fill-color": c.green, "fill-opacity": 0.6 } },
      { id: "water", type: "fill", ...src, "source-layer": "water", paint: { "fill-color": c.sea } },
      { id: "river", type: "line", ...src, "source-layer": "waterway", minzoom: 9, paint: { "line-color": c.sea, "line-width": 1.2 } },
      { id: "minor", type: "line", ...src, "source-layer": "transportation", minzoom: 12, filter: ["in", ["get", "class"], ["literal", ["minor", "tertiary"]]], paint: { "line-color": c.road, "line-width": 1.2 } },
      { id: "road", type: "line", ...src, "source-layer": "transportation", minzoom: 9, filter: ["in", ["get", "class"], ["literal", ["primary", "secondary"]]], paint: { "line-color": c.road, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.8, 14, 4] } },
      { id: "major", type: "line", ...src, "source-layer": "transportation", minzoom: 5, filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk"]]], paint: { "line-color": c.major, "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.6, 14, 5] } },
      { id: "border", type: "line", ...src, "source-layer": "boundary", filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]], paint: { "line-color": c.border, "line-width": 1.2, "line-dasharray": [3, 2] } },
      {
        id: "places", type: "symbol", ...src, "source-layer": "place",
        filter: ["in", ["get", "class"], ["literal", ["city", "town", "village", "island"]]],
        layout: { "text-field": name, "text-font": ["Noto Sans Regular"], "text-size": ["match", ["get", "class"], "city", 15, "town", 13, 12], "text-max-width": 8, "text-padding": 12 },
        paint: { "text-color": c.text, "text-halo-color": c.halo, "text-halo-width": 1.5 },
      },
    ],
  };
}
