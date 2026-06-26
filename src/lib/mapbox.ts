import { getCachedRoute, isDatabaseConfigured, saveCachedRoute, setRoutePreference } from "./db";
import { lineBetween } from "./geo";
import { routeCacheKey } from "./notion";
import type { LngLat, TravelType } from "./types";

export async function getDirectionsRoute(params: {
  eventId: string;
  type: TravelType;
  origin: LngLat;
  destination: LngLat;
}) {
  const cacheKey = routeCacheKey(params.type, params.origin, params.destination);
  const cached = await getCachedRoute(cacheKey);
  if (cached) {
    await setRoutePreference(params.eventId, "directions");
    return {
      geometry: cached,
      cacheStatus: "cached" as const,
      databaseConfigured: isDatabaseConfigured()
    };
  }

  if (!process.env.MAPBOX_API_KEY) {
    return {
      geometry: lineBetween(params.origin, params.destination),
      cacheStatus: "none" as const,
      databaseConfigured: isDatabaseConfigured()
    };
  }

  const profile = params.type === "train" ? "driving" : "driving";
  const url = new URL(
    `https://api.mapbox.com/directions/v5/mapbox/${profile}/${params.origin[0]},${params.origin[1]};${params.destination[0]},${params.destination[1]}`
  );
  url.searchParams.set("geometries", "geojson");
  url.searchParams.set("overview", "full");
  url.searchParams.set("access_token", process.env.MAPBOX_API_KEY);

  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Mapbox Directions failed with ${response.status}.`);
  }

  const payload = await response.json();
  const route = payload.routes?.[0];
  const geometry = route?.geometry as GeoJSON.LineString | undefined;
  if (!geometry) throw new Error("Mapbox Directions did not return route geometry.");

  await setRoutePreference(params.eventId, "directions");
  await saveCachedRoute({
    cacheKey,
    eventId: params.eventId,
    provider: "mapbox",
    profile,
    origin: params.origin,
    destination: params.destination,
    geometry,
    distanceMeters: typeof route.distance === "number" ? route.distance : null,
    durationSeconds: typeof route.duration === "number" ? route.duration : null
  });

  return {
    geometry,
    cacheStatus: "live" as const,
    databaseConfigured: isDatabaseConfigured()
  };
}
