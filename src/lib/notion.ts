import { airportCoordinates } from "./airports";
import { arcBetween, lineBetween, parseGoogleMapsRoute } from "./geo";
import { getCachedGeocode, getCachedRoute, getRoutePreference, isDatabaseConfigured, saveCachedGeocode } from "./db";
import type { LngLat, TravelEvent, TravelType } from "./types";

const DEFAULT_TRAVEL_DATABASE_ID = "367747af-406c-803e-97c8-f77b0436b892";
const DEFAULT_AIRPORTS_DATABASE_ID = "c794d5f9-f136-441b-9e92-30779e7ea0cf";

type NotionProperty = {
  type: string;
  title?: Array<{ plain_text: string }>;
  rich_text?: Array<{ plain_text: string }>;
  select?: { name: string } | null;
  date?: { start: string; end: string | null; time_zone: string | null } | null;
  url?: string | null;
  number?: number | null;
  relation?: Array<{ id: string }>;
  formula?: {
    type: string;
    string?: string | null;
    number?: number | null;
  };
};

type NotionPage = {
  id: string;
  properties: Record<string, NotionProperty>;
};

type NotionDatabase = {
  id: string;
  title: Array<{ plain_text: string }>;
};

export async function fetchTravelEvents(start?: string | null, end?: string | null): Promise<TravelEvent[]> {
  const databaseId = await findTravelDatabaseId();
  const pages = await queryTravelPages(databaseId, start, end);
  const events = await Promise.all(pages.map(normalizeTravelPage));
  const sorted = events.sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
  return enrichPointEvents(sorted);
}

const pageCache = new Map<string, Promise<NotionPage>>();
const airportCache = new Map<string, Promise<{ coordinates?: LngLat; label?: string | null } | null>>();

async function findTravelDatabaseId() {
  if (process.env.NOTION_TRAVEL_DB_ID) return process.env.NOTION_TRAVEL_DB_ID;
  if (DEFAULT_TRAVEL_DATABASE_ID) return DEFAULT_TRAVEL_DATABASE_ID;

  const result = await notionRequest<{ results: NotionDatabase[] }>("/search", {
    method: "POST",
    body: {
      query: "travel DB",
      filter: { value: "database", property: "object" },
      page_size: 10
    }
  });

  const database = result.results.find((candidate) => plainTitle(candidate.title).toLowerCase() === "travel db") ?? result.results[0];
  if (!database) throw new Error("Could not find a Notion database named travel DB.");
  return database.id;
}

async function queryTravelPages(databaseId: string, start?: string | null, end?: string | null) {
  const pages: NotionPage[] = [];
  let cursor: string | null = null;

  do {
    const body: Record<string, unknown> = {
      page_size: 100,
      sorts: [{ property: "Start", direction: "ascending" }]
    };

    const filters = [];
    if (start) filters.push({ property: "Start", date: { on_or_after: start } });
    if (end) filters.push({ property: "Start", date: { on_or_before: end } });
    if (filters.length) body.filter = filters.length === 1 ? filters[0] : { and: filters };
    if (cursor) body.start_cursor = cursor;

    const result = await notionRequest<{ results: NotionPage[]; has_more: boolean; next_cursor: string | null }>(
      `/databases/${databaseId}/query`,
      {
        method: "POST",
        body
      }
    );

    pages.push(...result.results);
    cursor = result.has_more ? result.next_cursor : null;
  } while (cursor);

  return pages;
}

async function normalizeTravelPage(page: NotionPage): Promise<TravelEvent> {
  const title = readTitle(page.properties.Title);
  const type = normalizeType(readSelect(page.properties.Type));
  const start = readDate(page.properties.Start);
  const end = readDate(page.properties.End);
  const googleMapsLink = readUrl(page.properties["google maps link"]);
  const routeCoordinates = parseGoogleMapsRoute(googleMapsLink);
  const fromLocation = await readRelatedLocation(page.properties, ["from_loc", "from_ap"]);
  const toLocation = await readRelatedLocation(page.properties, ["to_loc", "to_ap"]);
  const pointLocation = await readRelatedLocation(page.properties, ["from_loc", "to_loc", "from_ap", "to_ap"]);
  const directPoint = readPointCoordinates(page.properties);
  const directOrigin = readCoordinatePair(page.properties, ["from", "origin", "start"]);
  const directDestination = readCoordinatePair(page.properties, ["to", "destination", "end"]);
  const flightCodes = type === "flight" ? parseFlightCodes(title) : null;
  const [fromAirport, toAirport] = await Promise.all([
    flightCodes?.from ? readAirportByCode(flightCodes.from) : null,
    flightCodes?.to ? readAirportByCode(flightCodes.to) : null
  ]);
  const origin =
    fromLocation?.coordinates ??
    directOrigin ??
    routeCoordinates.origin ??
    fromAirport?.coordinates ??
    airportCoordinates(flightCodes?.from);
  const destination =
    toLocation?.coordinates ??
    directDestination ??
    routeCoordinates.destination ??
    toAirport?.coordinates ??
    airportCoordinates(flightCodes?.to);
  const preference = await getRoutePreference(page.id);
  const cacheKey = origin && destination ? routeCacheKey(type, origin, destination) : null;
  const cachedRoute = cacheKey ? await getCachedRoute(cacheKey) : null;
  const routeMode = preference ?? (cachedRoute ? "directions" : "straight");
  const isFlight = type === "flight";

  return {
    id: page.id,
    title,
    type,
    status: readSelect(page.properties.Status),
    source: readSelect(page.properties.Source),
    sourceId: readText(page.properties["Source ID"]),
    start,
    end,
    notes: readText(page.properties.Notes),
    address: pointLocation?.address ?? readAddress(page.properties),
    carrierHotel: readText(page.properties["Carrier / Hotel"]),
    flightNumber: readText(page.properties["Flight #"]),
    confirmationNumber: readText(page.properties["Confirmation #"]),
    googleMapsLink,
    origin,
    destination,
    point: pointLocation?.coordinates ?? directPoint,
    routeMode,
    routeGeometry: cachedRoute ?? (origin && destination ? (isFlight ? arcBetween(origin, destination) : lineBetween(origin, destination)) : undefined),
    routeCacheStatus: cachedRoute ? "cached" : "none",
    needsGeocode: !(pointLocation?.coordinates ?? directPoint) && (type === "hotel" || type === "show"),
    locationLabel: pointLocation?.label ?? (directPoint ? readAddress(page.properties) ?? title : null)
  };
}

async function readRelatedLocation(properties: Record<string, NotionProperty>, relationNames: string[]) {
  const relationId = relationNames.flatMap((name) => readRelationIds(properties[name]))[0];
  if (!relationId) return null;

  try {
    const page = await fetchPage(relationId);
    const coordinates = readPointCoordinates(page.properties);
    const address = readAddress(page.properties);
    const label = readPageLabel(page);
    if (!coordinates && !address && !label) return null;
    return { coordinates, address, label };
  } catch {
    return null;
  }
}

async function fetchPage(pageId: string) {
  if (!pageCache.has(pageId)) {
    pageCache.set(pageId, notionRequest<NotionPage>(`/pages/${pageId}`, { method: "GET" }));
  }
  return pageCache.get(pageId)!;
}

async function readAirportByCode(code: string) {
  const normalizedCode = code.trim().toUpperCase();
  if (!normalizedCode) return null;

  if (!airportCache.has(normalizedCode)) {
    airportCache.set(normalizedCode, queryAirportByCode(normalizedCode));
  }

  return airportCache.get(normalizedCode)!;
}

async function queryAirportByCode(code: string) {
  const databaseId = process.env.NOTION_AIRPORTS_DB_ID || DEFAULT_AIRPORTS_DATABASE_ID;
  if (!databaseId) return null;

  try {
    const result = await notionRequest<{ results: NotionPage[] }>(`/databases/${databaseId}/query`, {
      method: "POST",
      body: {
        page_size: 1,
        filter: {
          property: "IATA",
          title: { equals: code }
        }
      }
    });
    const page = result.results[0];
    if (!page) return null;

    const coordinates = readPointCoordinates(page.properties);
    const name = readTextLike(page.properties.Name);
    const city = readTextLike(page.properties.City);
    const region = readTextLike(page.properties["State / Country"]);
    const labelParts = [code, name, city, region].filter(Boolean);
    return {
      coordinates,
      label: labelParts.length ? labelParts.join(" - ") : code
    };
  } catch {
    return null;
  }
}

async function enrichPointEvents(events: TravelEvent[]) {
  const routeEndpoints = events.flatMap((event) => {
    if (!event.origin || !event.destination) return [];
    const labels = routeEndpointLabels(event.title);
    return [
      { event, label: labels.origin, coordinates: event.origin, role: "origin" as const },
      { event, label: labels.destination, coordinates: event.destination, role: "destination" as const }
    ];
  });

  return Promise.all(
    events.map(async (event) => {
      if (event.type !== "hotel" && event.type !== "show") return event;
      if (event.point) return event;

      const query = cleanLocationQuery(event.type === "hotel" ? event.carrierHotel || event.title : event.title);
      if (!query) return event;

      const matchedEndpoint = routeEndpoints.find((endpoint) => labelsMatch(query, endpoint.label));
      if (matchedEndpoint) {
        return {
          ...event,
          point: matchedEndpoint.coordinates,
          needsGeocode: false,
          locationLabel: matchedEndpoint.label
        };
      }

      const cached = await getCachedGeocode(query);
      if (cached) {
        return {
          ...event,
          point: cached,
          needsGeocode: false,
          locationLabel: query
        };
      }

      const proximity = nearestEndpoint(event, routeEndpoints)?.coordinates;
      if (!process.env.MAPBOX_API_KEY || !proximity) return event;

      try {
        const geocoded = await geocode(query, proximity);
        if (
          geocoded &&
          (distanceKm(proximity, geocoded.coordinates) > 220 || !hasSharedLocationToken(query, geocoded.label))
        ) {
          return event;
        }
        if (geocoded && isDatabaseConfigured()) {
          await saveCachedGeocode(query, geocoded.coordinates, geocoded.label);
        }
        return {
          ...event,
          point: geocoded?.coordinates,
          needsGeocode: !geocoded,
          locationLabel: geocoded?.label ?? null
        };
      } catch {
        return event;
      }
    })
  );
}

function nearestEndpoint(
  event: TravelEvent,
  endpoints: Array<{ event: TravelEvent; label: string; coordinates: LngLat; role: "origin" | "destination" }>
) {
  const eventTime = event.start ? new Date(event.start).getTime() : 0;
  const eventDay = event.start?.slice(0, 10);
  const isDateOnly = Boolean(event.start && !event.start.includes("T"));
  const candidates = endpoints
    .map((endpoint) => {
      const endpointTime = endpoint.event.start ? new Date(endpoint.event.start).getTime() : 0;
      return {
        ...endpoint,
        distance: Math.abs(eventTime - endpointTime),
        sameDay: Boolean(eventDay && endpoint.event.start?.slice(0, 10) === eventDay)
      };
    })
    .filter((endpoint) => endpoint.distance <= 1000 * 60 * 60 * 24 * 3)
    .sort((a, b) => {
      if (isDateOnly && a.sameDay !== b.sameDay) return a.sameDay ? -1 : 1;
      if (isDateOnly && a.role !== b.role) return a.role === "destination" ? -1 : 1;
      return a.distance - b.distance;
    });

  return candidates[0] ?? null;
}

async function geocode(query: string, proximity?: LngLat): Promise<{ coordinates: LngLat; label: string | null } | null> {
  const url = new URL("https://api.mapbox.com/search/geocode/v6/forward");
  url.searchParams.set("q", query);
  url.searchParams.set("limit", "1");
  url.searchParams.set("access_token", process.env.MAPBOX_API_KEY ?? "");
  if (proximity) url.searchParams.set("proximity", proximity.join(","));

  const response = await fetch(url, { next: { revalidate: 86400 } });
  if (!response.ok) return null;
  const data = await response.json();
  const feature = data.features?.[0];
  const coordinates = feature?.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  return {
    coordinates: [Number(coordinates[0]), Number(coordinates[1])],
    label: feature.properties?.full_address ?? feature.properties?.name ?? null
  };
}

export function routeCacheKey(type: TravelType, origin: LngLat, destination: LngLat) {
  return `${type}:${origin.map(roundCoord).join(",")}:${destination.map(roundCoord).join(",")}`;
}

function roundCoord(value: number) {
  return value.toFixed(5);
}

function parseFlightCodes(title: string): { from: string; to: string } | null {
  const match = title.match(/\b([A-Z]{3})\s*→\s*([A-Z]{3})\b/);
  if (!match) return null;
  return { from: match[1], to: match[2] };
}

function normalizeType(value: string | null): TravelType {
  if (value === "hotel" || value === "show" || value === "drive" || value === "flight" || value === "train") return value;
  return "unknown";
}

function cleanLocationQuery(value: string | null) {
  return value?.replace(/^[^\p{L}\p{N}]+/u, "").replace(/\s+/g, " ").trim() || null;
}

function routeEndpointLabels(title: string) {
  const cleanTitle = cleanLocationQuery(title) ?? title;
  const [origin = "", rest = ""] = cleanTitle.split("→").map((part) => part.trim());
  const destination = rest.split("·")[0]?.trim() ?? "";
  return {
    origin,
    destination
  };
}

function labelsMatch(query: string, endpoint: string) {
  const a = normalizeLabel(query);
  const b = normalizeLabel(endpoint);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length < 4 || b.length < 4) return false;
  return a.includes(b) || b.includes(a);
}

function normalizeLabel(value: string) {
  return value
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .replace(/\b(hotel|resort|casino|autograph collection|residences|theatre|arena|amphitheatre|amphitheater)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hasSharedLocationToken(query: string, label: string | null) {
  if (!label) return false;
  const queryTokens = locationTokens(query);
  const labelTokens = new Set(locationTokens(label));
  return queryTokens.some((token) => labelTokens.has(token));
}

function locationTokens(value: string) {
  const ignored = new Set([
    "the",
    "hotel",
    "resort",
    "casino",
    "center",
    "centre",
    "arena",
    "road",
    "street",
    "avenue",
    "drive",
    "residences",
    "autograph",
    "collection"
  ]);
  return normalizeLabel(value)
    .split(" ")
    .filter((token) => token.length >= 4 && !ignored.has(token));
}

function distanceKm(a: LngLat, b: LngLat) {
  const radiusKm = 6371;
  const lat1 = toRadians(a[1]);
  const lat2 = toRadians(b[1]);
  const deltaLat = toRadians(b[1] - a[1]);
  const deltaLng = toRadians(b[0] - a[0]);
  const h =
    Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) * Math.sin(deltaLng / 2);
  return radiusKm * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function toRadians(value: number) {
  return (value * Math.PI) / 180;
}

function readTitle(prop?: NotionProperty) {
  return prop?.title?.map((item) => item.plain_text).join("") || "Untitled";
}

function readText(prop?: NotionProperty) {
  return prop?.rich_text?.map((item) => item.plain_text).join("") || null;
}

function readSelect(prop?: NotionProperty) {
  return prop?.select?.name || null;
}

function readDate(prop?: NotionProperty) {
  return prop?.date?.start || null;
}

function readUrl(prop?: NotionProperty) {
  return prop?.url || null;
}

function readRelationIds(prop?: NotionProperty) {
  return prop?.relation?.map((item) => item.id) ?? [];
}

function readPageLabel(page: NotionPage) {
  const titleEntry = Object.entries(page.properties).find(([, property]) => property.type === "title");
  return titleEntry ? readTitle(titleEntry[1]) : null;
}

function readAddress(properties: Record<string, NotionProperty>) {
  const addressEntry = Object.entries(properties).find(([name]) => normalizePropertyName(name).includes("address"));
  return addressEntry ? readTextLike(addressEntry[1]) : null;
}

function readPointCoordinates(properties: Record<string, NotionProperty>): LngLat | undefined {
  return readCoordinatePair(properties, [""]);
}

function readCoordinatePair(properties: Record<string, NotionProperty>, prefixes: string[]): LngLat | undefined {
  const entries = Object.entries(properties);
  const normalized = entries.map(([name, property]) => ({
    name,
    normalized: normalizePropertyName(name),
    property
  }));

  for (const prefix of prefixes) {
    const prefixNeedle = normalizePropertyName(prefix);
    const lat = normalized.find((entry) => isLatitudeName(entry.normalized, prefixNeedle));
    const lng = normalized.find((entry) => isLongitudeName(entry.normalized, prefixNeedle));
    const latValue = lat ? readNumberLike(lat.property) : null;
    const lngValue = lng ? readNumberLike(lng.property) : null;
    if (latValue == null || lngValue == null) continue;
    if (Math.abs(latValue) > 90 || Math.abs(lngValue) > 180) continue;
    return [lngValue, latValue];
  }

  return undefined;
}

function isLatitudeName(name: string, prefix: string) {
  if (prefix && !(name.startsWith(`${prefix} `) || name.startsWith(prefix))) return false;
  const withoutPrefix = prefix ? name.replace(new RegExp(`^${prefix}\\s*`), "") : name;
  return withoutPrefix === "lat" || withoutPrefix === "latitude";
}

function isLongitudeName(name: string, prefix: string) {
  if (prefix && !(name.startsWith(`${prefix} `) || name.startsWith(prefix))) return false;
  const withoutPrefix = prefix ? name.replace(new RegExp(`^${prefix}\\s*`), "") : name;
  return withoutPrefix === "lng" || withoutPrefix === "lon" || withoutPrefix === "long" || withoutPrefix === "longitude";
}

function normalizePropertyName(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function readNumberLike(prop?: NotionProperty) {
  if (!prop) return null;
  if (prop.type === "number") return typeof prop.number === "number" ? prop.number : null;
  if (prop.type === "formula" && prop.formula?.type === "number") {
    return typeof prop.formula.number === "number" ? prop.formula.number : null;
  }

  const text = readTextLike(prop);
  if (!text) return null;
  const parsed = Number(text.trim());
  return Number.isFinite(parsed) ? parsed : null;
}

function readTextLike(prop?: NotionProperty) {
  if (!prop) return null;
  if (prop.type === "rich_text") return readText(prop);
  if (prop.type === "title") return readTitle(prop);
  if (prop.type === "url") return prop.url || null;
  if (prop.type === "formula" && prop.formula?.type === "string") return prop.formula.string || null;
  if (prop.type === "number" && typeof prop.number === "number") return String(prop.number);
  return null;
}

function plainTitle(title: Array<{ plain_text: string }>) {
  return title.map((item) => item.plain_text).join("");
}

async function notionRequest<T>(path: string, options: { method: "GET" | "POST"; body?: unknown }): Promise<T> {
  if (!process.env.NOTION_API_KEY) {
    throw new Error("NOTION_API_KEY is missing.");
  }

  const response = await fetch(`https://api.notion.com/v1${path}`, {
    method: options.method,
    headers: {
      Authorization: `Bearer ${process.env.NOTION_API_KEY}`,
      "Notion-Version": "2022-06-28",
      "Content-Type": "application/json"
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    cache: "no-store"
  });

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.message ?? `Notion request failed with ${response.status}.`);
  }

  return payload as T;
}
