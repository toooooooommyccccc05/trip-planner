import type { Capabilities } from "@/types";

export const dynamic = "force-dynamic";

/** 只回報有沒有設定金鑰，不會回傳金鑰本身 */
export function GET() {
  const maps = Boolean(process.env.GOOGLE_MAPS_API_KEY);
  return Response.json({ places: maps, routes: maps, gemini: Boolean(process.env.GEMINI_API_KEY) } satisfies Capabilities);
}
