import type { z } from "zod";

const DAY = 24 * 60 * 60 * 1000;
const cache = new Map<string, { at: number; value: unknown }>();

/** 伺服器記憶體快取 24 小時；重新啟動就會清空，瀏覽器端另有一份 */
export async function cached<T>(key: string, force: boolean, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && !force && Date.now() - hit.at < DAY) return hit.value as T;
  const value = await load();
  if (cache.size >= 500) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), value });
  return value;
}

const hits = new Map<string, number[]>();
const LIMIT = 60;

/** 金鑰在伺服器上，任何人呼叫都算你的額度，所以要限流；ACCESS_CODE 可以完全鎖住 */
function guard(req: Request): Response | null {
  const code = process.env.ACCESS_CODE;
  if (code && req.headers.get("x-access-code") !== code) {
    return Response.json({ error: "需要通行碼，請到設定填寫" }, { status: 401 });
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= LIMIT) return Response.json({ error: "查詢太頻繁，請等一分鐘再試" }, { status: 429 });
  if (hits.size > 5000) hits.clear();
  hits.set(ip, [...recent, now]);
  return null;
}

export function handler<S extends z.ZodType>(schema: S, run: (body: z.infer<S>) => Promise<unknown>) {
  return async (req: Request): Promise<Response> => {
    const denied = guard(req);
    if (denied) return denied;
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "資料格式不正確" }, { status: 400 });
    try {
      return Response.json(await run(parsed.data));
    } catch (e) {
      const timeout = e instanceof Error && e.name === "TimeoutError";
      return Response.json({ error: timeout ? "查詢逾時，請再試一次" : e instanceof Error ? e.message : "查詢失敗" }, { status: 502 });
    }
  };
}
