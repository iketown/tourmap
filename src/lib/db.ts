import { neon } from "@neondatabase/serverless";
import type { LngLat, RouteMode } from "./types";

const databaseUrl = process.env.DATABASE_URL;
const sql = databaseUrl ? neon(databaseUrl) : null;

export function isDatabaseConfigured() {
  return Boolean(sql);
}

export async function getRoutePreference(eventId: string): Promise<RouteMode | null> {
  if (!sql) return null;
  const rows = await sql`
    select route_mode
    from event_preferences
    where event_id = ${eventId}
    limit 1
  `;
  const routeMode = rows[0]?.route_mode;
  return routeMode === "directions" || routeMode === "straight" ? routeMode : null;
}

export async function setRoutePreference(eventId: string, routeMode: RouteMode) {
  if (!sql) return;
  await sql`
    insert into event_preferences (event_id, route_mode, updated_at)
    values (${eventId}, ${routeMode}, now())
    on conflict (event_id)
    do update set route_mode = excluded.route_mode, updated_at = now()
  `;
}

export async function getCachedRoute(cacheKey: string): Promise<GeoJSON.LineString | null> {
  if (!sql) return null;
  const rows = await sql`
    select geometry
    from route_cache
    where cache_key = ${cacheKey}
    limit 1
  `;
  return (rows[0]?.geometry as GeoJSON.LineString | undefined) ?? null;
}

export async function saveCachedRoute(params: {
  cacheKey: string;
  eventId: string;
  provider: string;
  profile: string;
  origin: LngLat;
  destination: LngLat;
  geometry: GeoJSON.LineString;
  distanceMeters: number | null;
  durationSeconds: number | null;
}) {
  if (!sql) return;
  await sql`
    insert into route_cache (
      cache_key,
      event_id,
      provider,
      profile,
      origin_lng,
      origin_lat,
      destination_lng,
      destination_lat,
      geometry,
      distance_meters,
      duration_seconds,
      updated_at
    )
    values (
      ${params.cacheKey},
      ${params.eventId},
      ${params.provider},
      ${params.profile},
      ${params.origin[0]},
      ${params.origin[1]},
      ${params.destination[0]},
      ${params.destination[1]},
      ${JSON.stringify(params.geometry)}::jsonb,
      ${params.distanceMeters},
      ${params.durationSeconds},
      now()
    )
    on conflict (cache_key)
    do update set
      event_id = excluded.event_id,
      provider = excluded.provider,
      profile = excluded.profile,
      origin_lng = excluded.origin_lng,
      origin_lat = excluded.origin_lat,
      destination_lng = excluded.destination_lng,
      destination_lat = excluded.destination_lat,
      geometry = excluded.geometry,
      distance_meters = excluded.distance_meters,
      duration_seconds = excluded.duration_seconds,
      updated_at = now()
  `;
}

export async function getCachedGeocode(query: string): Promise<LngLat | null> {
  if (!sql) return null;
  const rows = await sql`
    select lng, lat
    from geocode_cache
    where query = ${query}
    limit 1
  `;
  if (!rows[0]) return null;
  return [Number(rows[0].lng), Number(rows[0].lat)];
}

export async function saveCachedGeocode(query: string, coordinates: LngLat, label: string | null) {
  if (!sql) return;
  await sql`
    insert into geocode_cache (query, lng, lat, label, updated_at)
    values (${query}, ${coordinates[0]}, ${coordinates[1]}, ${label}, now())
    on conflict (query)
    do update set lng = excluded.lng, lat = excluded.lat, label = excluded.label, updated_at = now()
  `;
}
