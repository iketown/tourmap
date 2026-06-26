import { NextResponse } from "next/server";
import { isDatabaseConfigured } from "@/lib/db";
import { fetchTravelEvents } from "@/lib/notion";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const start = url.searchParams.get("start") || null;
    const end = url.searchParams.get("end") || null;
    const events = await fetchTravelEvents(start, end);
    const eventStarts = events.map((event) => event.start).filter(Boolean).sort() as string[];

    return NextResponse.json({
      events,
      mapbox: {
        styleUrl: process.env.MAPBOX_STYLE_URL,
        accessToken: process.env.MAPBOX_API_KEY
      },
      capabilities: {
        databaseConfigured: isDatabaseConfigured(),
        routeCaching: isDatabaseConfigured(),
        geocoding: Boolean(process.env.MAPBOX_API_KEY),
        directions: Boolean(process.env.MAPBOX_API_KEY)
      },
      dateRange: {
        start: start ?? eventStarts[0] ?? null,
        end: end ?? eventStarts.at(-1) ?? null
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown travel API error.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
