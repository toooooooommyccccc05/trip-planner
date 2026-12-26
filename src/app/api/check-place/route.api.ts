import { PlaceBody } from "@/lib/api-schema";
import { checkPlace } from "@/lib/providers/places";
import { cached, handler } from "@/lib/server";

export const POST = handler(PlaceBody, ({ force, ...q }) =>
  cached(`place|${JSON.stringify(q)}`, force ?? false, () => checkPlace(q, process.env.GOOGLE_MAPS_API_KEY)),
);
