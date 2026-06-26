import type { LngLat } from "./types";

export function parseGoogleMapsRoute(url: string | null | undefined): { origin?: LngLat; destination?: LngLat } {
  if (!url) return {};

  try {
    const parsed = new URL(url);
    return {
      origin: parseLatLngParam(parsed.searchParams.get("origin")),
      destination: parseLatLngParam(parsed.searchParams.get("destination"))
    };
  } catch {
    return {};
  }
}

export function parseLatLngParam(value: string | null): LngLat | undefined {
  if (!value) return undefined;
  const [latString, lngString] = value.split(",");
  const lat = Number(latString);
  const lng = Number(lngString);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return undefined;
  return [lng, lat];
}

export function lineBetween(origin: LngLat, destination: LngLat): GeoJSON.LineString {
  return {
    type: "LineString",
    coordinates: [origin, destination]
  };
}

export function arcBetween(origin: LngLat, destination: LngLat, segments = 72): GeoJSON.LineString {
  const coordinates: LngLat[] = [];
  const midLift = Math.max(0.8, Math.min(8, distanceDegrees(origin, destination) * 0.22));

  for (let index = 0; index <= segments; index += 1) {
    const t = index / segments;
    const lng = origin[0] + (destination[0] - origin[0]) * t;
    const lat = origin[1] + (destination[1] - origin[1]) * t + Math.sin(Math.PI * t) * midLift;
    coordinates.push([lng, lat]);
  }

  return {
    type: "LineString",
    coordinates
  };
}

function distanceDegrees(a: LngLat, b: LngLat) {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return Math.sqrt(dx * dx + dy * dy);
}

export function featureCollection(features: GeoJSON.Feature[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features
  };
}

export function boundsForEvents(events: Array<{ origin?: LngLat; destination?: LngLat; point?: LngLat }>) {
  const points = events.flatMap((event) => [event.origin, event.destination, event.point]).filter(Boolean) as LngLat[];
  if (!points.length) return null;

  return points.reduce(
    (bounds, point) => ({
      west: Math.min(bounds.west, point[0]),
      south: Math.min(bounds.south, point[1]),
      east: Math.max(bounds.east, point[0]),
      north: Math.max(bounds.north, point[1])
    }),
    {
      west: points[0][0],
      south: points[0][1],
      east: points[0][0],
      north: points[0][1]
    }
  );
}
