import { ClosureBody } from "@/lib/api-schema";
import { checkClosure } from "@/lib/providers/closure";
import { cached, handler } from "@/lib/server";

export const maxDuration = 60;

export const POST = handler(ClosureBody, ({ force, ...q }) =>
  cached(`closure|${q.name}|${q.city}|${q.date}`, force ?? false, () =>
    checkClosure(q, process.env.GEMINI_API_KEY, process.env.GEMINI_MODEL || undefined),
  ),
);
