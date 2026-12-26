import { z } from "zod";
import type { ClosureCheck, DateStr } from "@/types";
import { weekday, weekdayName } from "../time";
import { mockClosure } from "./mock";

export interface ClosureQuery {
  name: string;
  city: string;
  date: DateStr;
  address?: string;
}

/** gemini-2.5-flash 已不開放給新專案，所以預設用較新的型號，可用 GEMINI_MODEL 覆寫 */
export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";

const Answer = z.object({
  status: z.enum(["open", "closed", "suspected_closure", "unknown"]),
  summary: z.string().max(400),
  confidence: z.enum(["high", "medium", "low"]),
});

export function buildPrompt(q: ClosureQuery): string {
  const [y, m, d] = q.date.split("-").map(Number);
  const when = `${y}/${m}/${d}（${weekdayName(weekday(q.date))}）`;
  return `你要查證一間店在特定日期有沒有營業。請務必使用 Google 搜尋，不要憑記憶回答。

店名：${q.name}
城市：${q.city || "未提供"}${q.address ? `\n地址：${q.address}` : ""}
造訪日期：${when}

請至少搜尋這幾種組合（店家在日本或其他國家時，也要用當地語言搜尋）：
- "${q.name}" "${q.city}" "${m}月${d}日" (臨時公休 OR 公休 OR 特別營業 OR 臨時休業 OR 休業 OR closed)
- "${q.name}" 官網、Instagram、Facebook、X 的最新公告
- "${q.name}" ${y}年${m}月 營業日 OR 営業カレンダー OR お知らせ

判斷規則：
- closed：有來源明確指出「這一天」不營業，包含固定公休日。
- suspected_closure：有公告提到附近日期、期間不明，或來源互相矛盾。
- open：找到這間店的近期資訊，而且沒有任何公告指出這一天休息。
- unknown：找不到這間店的可靠資訊，或分不清是不是同一間店、同一分店。
- 往年的公告、同名的其他分店，不能當成這一天的證據。
- 沒把握就選 unknown，不要猜。

只輸出一個 JSON 物件，不要有其他文字：
{"status":"open|closed|suspected_closure|unknown","summary":"一句繁體中文說明，寫出依據與公告日期","confidence":"high|medium|low"}`;
}

interface GeminiResponse {
  candidates?: {
    content?: { parts?: { text?: string; thought?: boolean }[] };
    groundingMetadata?: {
      webSearchQueries?: string[];
      groundingChunks?: { web?: { uri?: string; title?: string } }[];
    };
  }[];
}

/** 取出文字裡第一個完整的 JSON 物件（模型偶爾會包 ``` 或加註解） */
function extractJson(text: string): unknown {
  for (let start = text.indexOf("{"); start >= 0; start = text.indexOf("{", start + 1)) {
    for (let end = text.indexOf("}", start); end >= 0; end = text.indexOf("}", end + 1)) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        // 還不是完整物件，往後找下一個 }
      }
    }
  }
  return null;
}

/**
 * 來源只採用 Google 回傳的 groundingChunks，不採用模型自己寫的網址（可能是編的）。
 * 沒有來源的「營業中」或「公休」一律降級，不能亮綠燈或直接剔除。
 */
export function parseClosure(data: GeminiResponse): ClosureCheck {
  const c = data.candidates?.[0];
  const text = (c?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("");
  const meta = c?.groundingMetadata;
  const sources = [
    ...new Map(
      (meta?.groundingChunks ?? [])
        .filter((g) => g.web?.uri?.startsWith("https://"))
        .map((g) => [g.web!.uri!, { title: g.web!.title || "來源", url: g.web!.uri! }]),
    ).values(),
  ].slice(0, 6);
  const base = { origin: "gemini" as const, checkedAt: new Date().toISOString(), sources, queries: meta?.webSearchQueries?.slice(0, 5) };

  const parsed = Answer.safeParse(extractJson(text));
  if (!parsed.success) {
    return { ...base, status: "unknown", confidence: "low", summary: "AI 回覆的格式無法判讀，請人工確認" };
  }
  const { status, summary, confidence } = parsed.data;
  if (!sources.length && status !== "unknown") {
    return {
      ...base,
      status: status === "open" ? "unknown" : "suspected_closure",
      confidence: "low",
      summary: `${summary}（沒有附上來源，請人工確認）`,
    };
  }
  if (status === "closed" && confidence === "low") return { ...base, status: "suspected_closure", confidence, summary };
  return { ...base, status, summary, confidence };
}

export async function checkClosure(q: ClosureQuery, key: string | undefined, model = DEFAULT_GEMINI_MODEL): Promise<ClosureCheck> {
  if (!key || q.name.startsWith("示範")) return mockClosure(q.name, q.date);
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: buildPrompt(q) }] }],
        tools: [{ google_search: {} }],
      }),
      signal: AbortSignal.timeout(60_000),
    },
  );
  if (!res.ok) {
    throw new Error(
      res.status === 429 ? "Gemini 額度用完了，請晚點再查" : res.status === 404 ? `Gemini 沒有 ${model} 這個模型，請改設定` : `Gemini 回應 ${res.status}`,
    );
  }
  return parseClosure((await res.json()) as GeminiResponse);
}
