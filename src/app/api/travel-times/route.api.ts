import { TravelBody } from "@/lib/api-schema";
import { travelTimes } from "@/lib/providers/routes";
import { handler } from "@/lib/server";

export const POST = handler(TravelBody, (q) => travelTimes(q, process.env.GOOGLE_MAPS_API_KEY));
