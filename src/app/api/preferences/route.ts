import { NextResponse } from "next/server";
import { isDatabaseConfigured, setRoutePreference } from "@/lib/db";
import type { RouteMode } from "@/lib/types";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { eventId?: string; routeMode?: RouteMode };
    if (!body.eventId || (body.routeMode !== "straight" && body.routeMode !== "directions")) {
      return NextResponse.json({ error: "eventId and routeMode are required." }, { status: 400 });
    }

    await setRoutePreference(body.eventId, body.routeMode);
    return NextResponse.json({ ok: true, databaseConfigured: isDatabaseConfigured() });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown preference API error.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
