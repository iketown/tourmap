import { NextResponse } from "next/server";
import { getDirectionsRoute } from "@/lib/mapbox";
import type { LngLat, TravelType } from "@/lib/types";

export const runtime = "nodejs";

type DirectionsRequest = {
  eventId: string;
  type: TravelType;
  origin: LngLat;
  destination: LngLat;
};

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as DirectionsRequest;
    if (!body.eventId || !body.origin || !body.destination) {
      return NextResponse.json({ error: "eventId, origin, and destination are required." }, { status: 400 });
    }

    const route = await getDirectionsRoute(body);
    return NextResponse.json(route);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown directions API error.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
