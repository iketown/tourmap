"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import mapboxgl, { LngLatBounds } from "mapbox-gl";
import { Bed, CalendarDays, CircleDot, Database, LocateFixed, MapPinned, Mic2, Plane, RefreshCw, Route, TrainFront } from "lucide-react";
import { boundsForEvents, featureCollection, lineBetween } from "@/lib/geo";
import type { TourRange, ToursApiResponse, TravelApiResponse, TravelEvent, TravelType } from "@/lib/types";

type LoadState = "idle" | "loading" | "ready" | "error";
type DateRange = { start: string; end: string };

const TYPE_COLORS: Record<TravelType, string> = {
  hotel: "#8b9aad",
  show: "#ff735c",
  drive: "#f6a12a",
  flight: "#4da3ff",
  train: "#35c989",
  unknown: "#c9d1dc"
};

const TYPE_LABELS: Record<TravelType, string> = {
  hotel: "Hotel",
  show: "Show",
  drive: "Drive",
  flight: "Flight",
  train: "Train",
  unknown: "Other"
};

const ANT_DASH_SEQUENCE = [
  [0, 3.1, 0.35],
  [0.09, 3.1, 0.26],
  [0.18, 3.1, 0.17],
  [0.27, 3.1, 0.08],
  [0.35, 3.1, 0],
  [0, 0.09, 0.35, 3.01],
  [0, 0.18, 0.35, 2.92],
  [0, 0.27, 0.35, 2.83],
  [0, 0.36, 0.35, 2.74],
  [0, 0.45, 0.35, 2.65],
  [0, 0.54, 0.35, 2.56],
  [0, 0.63, 0.35, 2.47],
  [0, 0.72, 0.35, 2.38],
  [0, 0.81, 0.35, 2.29],
  [0, 0.9, 0.35, 2.2],
  [0, 0.99, 0.35, 2.11],
  [0, 1.08, 0.35, 2.02],
  [0, 1.17, 0.35, 1.93],
  [0, 1.26, 0.35, 1.84],
  [0, 1.35, 0.35, 1.75],
  [0, 1.44, 0.35, 1.66],
  [0, 1.53, 0.35, 1.57],
  [0, 1.62, 0.35, 1.48],
  [0, 1.71, 0.35, 1.39],
  [0, 1.8, 0.35, 1.3],
  [0, 1.89, 0.35, 1.21],
  [0, 1.98, 0.35, 1.12],
  [0, 2.07, 0.35, 1.03],
  [0, 2.16, 0.35, 0.94],
  [0, 2.25, 0.35, 0.85],
  [0, 2.34, 0.35, 0.76],
  [0, 2.43, 0.35, 0.67],
  [0, 2.52, 0.35, 0.58],
  [0, 2.61, 0.35, 0.49],
  [0, 2.7, 0.35, 0.4],
  [0, 2.79, 0.35, 0.31],
  [0, 2.88, 0.35, 0.22],
  [0, 2.97, 0.35, 0.13],
  [0, 3.06, 0.35, 0.04]
];

export default function Home() {
  const loadRequestId = useRef(0);
  const [events, setEvents] = useState<TravelEvent[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [timelineFocusId, setTimelineFocusId] = useState<string | null>(null);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [loadState, setLoadState] = useState<LoadState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [mapboxConfig, setMapboxConfig] = useState<TravelApiResponse["mapbox"] | null>(null);
  const [capabilities, setCapabilities] = useState<TravelApiResponse["capabilities"] | null>(null);
  const [tours, setTours] = useState<TourRange[]>([]);
  const [activeTypes, setActiveTypes] = useState<Record<TravelType, boolean>>({
    hotel: true,
    show: true,
    drive: true,
    flight: true,
    train: true,
    unknown: true
  });

  const filteredEvents = useMemo(
    () => events.filter((event) => activeTypes[event.type]),
    [activeTypes, events]
  );

  const selectedEvent = useMemo(
    () => filteredEvents.find((event) => event.id === selectedIds[0]) ?? firstMappableEvent(filteredEvents) ?? filteredEvents[0] ?? null,
    [filteredEvents, selectedIds]
  );

  useEffect(() => {
    if (selectedEvent && !selectedIds.length) setSelectedIds([selectedEvent.id]);
  }, [selectedEvent, selectedIds.length]);

  const today = useMemo(() => localDateString(new Date()), []);
  const tourButtons = useMemo(() => tours.filter((tour) => tour.end >= today).slice(0, 10), [today, tours]);
  const tourShowCounts = useMemo(() => {
    return new Map(
      tourButtons.map((tour) => [
        tour.id,
        eventsInRange(events, { start: tour.start, end: tour.end }).filter((event) => event.type === "show").length
      ])
    );
  }, [events, tourButtons]);

  async function loadTravel(scope?: {
    start?: string;
    end?: string;
    resolveSelectionRange?: (events: TravelEvent[]) => DateRange | null;
  }) {
    const requestId = ++loadRequestId.current;
    const requestedStart = scope?.start ?? start;
    const requestedEnd = scope?.end ?? end;
    setLoadState("loading");
    setError(null);
    try {
      const response = await fetch("/api/travel");
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Could not load travel data.");
      const data = payload as TravelApiResponse;
      if (requestId !== loadRequestId.current) return;
      setEvents(data.events);
      setMapboxConfig(data.mapbox);
      setCapabilities(data.capabilities);
      const resolvedRange = scope?.resolveSelectionRange?.(data.events) ?? null;
      const nextStart = resolvedRange?.start ?? requestedStart;
      const nextEnd = resolvedRange?.end ?? requestedEnd;
      const displayStart = nextStart || data.dateRange.start?.slice(0, 10) || "";
      const displayEnd = nextEnd || data.dateRange.end?.slice(0, 10) || "";
      setStart(displayStart);
      setEnd(displayEnd);
      if (nextStart && nextEnd) {
        selectRange(data.events, { start: nextStart, end: nextEnd });
      } else {
        setSelectedIds((current) => {
          const kept = current.filter((id) => data.events.some((event) => event.id === id));
          const fallback = firstMappableEvent(data.events)?.id ?? data.events[0]?.id;
          return kept.length ? kept : fallback ? [fallback] : [];
        });
        setTimelineFocusId(null);
      }
      setLoadState("ready");
    } catch (caught) {
      if (requestId !== loadRequestId.current) return;
      setLoadState("error");
      setError(caught instanceof Error ? caught.message : "Could not load travel data.");
    }
  }

  async function loadTours() {
    try {
      const response = await fetch("/api/tours");
      const data = (await response.json()) as ToursApiResponse;
      const loadedTours = data.tours ?? [];
      setTours(loadedTours);
      return loadedTours;
    } catch {
      setTours([]);
      return [];
    }
  }

  useEffect(() => {
    async function loadInitialData() {
      const loadedTours = await loadTours();
      await loadTravel({
        resolveSelectionRange: (loadedEvents) => initialRangeForEvents(loadedEvents, loadedTours, today)
      });
    }

    void loadInitialData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function selectRange(sourceEvents: TravelEvent[], range: { start: string; end: string }) {
    const matchedEvents = eventsInRange(sourceEvents, range);
    setSelectedIds(matchedEvents.map((event) => event.id));
    setTimelineFocusId(matchedEvents[0]?.id ?? null);
  }

  function applyRange(range: { start: string; end: string }) {
    setStart(range.start);
    setEnd(range.end);
    selectRange(events, range);
  }

  function selectDate(date: string) {
    const range = { start: date, end: date };
    const matchedEvents = eventsInRange(filteredEvents, range);
    setStart(date);
    setEnd(date);
    setSelectedIds(matchedEvents.map((event) => event.id));
    setTimelineFocusId(matchedEvents[0]?.id ?? null);
  }

  const selectEvent = useCallback((id: string, additive = false) => {
    setTimelineFocusId(id);
    setSelectedIds((current) => {
      if (!additive) return [id];
      return current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
    });
  }, []);

  async function requestRoadRoute(event: TravelEvent) {
    if (!event.origin || !event.destination) return;
    setEvents((current) =>
      current.map((item) => (item.id === event.id ? { ...item, routeCacheStatus: "live" } : item))
    );

    const response = await fetch("/api/routes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        eventId: event.id,
        type: event.type,
        origin: event.origin,
        destination: event.destination
      })
    });
    const payload = await response.json();
    if (!response.ok) {
      setError(payload.error ?? "Could not fetch road route.");
      return;
    }

    setEvents((current) =>
      current.map((item) =>
        item.id === event.id
          ? {
              ...item,
              routeMode: "directions",
              routeGeometry: payload.geometry,
              routeCacheStatus: payload.cacheStatus
            }
          : item
      )
    );
  }

  async function useStraightLine(event: TravelEvent) {
    if (!event.origin || !event.destination) return;
    setEvents((current) =>
      current.map((item) =>
        item.id === event.id
          ? {
              ...item,
              routeMode: "straight",
              routeGeometry: event.type === "flight" ? item.routeGeometry : lineBetween(event.origin!, event.destination!),
              routeCacheStatus: item.routeCacheStatus
            }
          : item
      )
    );
    await fetch("/api/preferences", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventId: event.id, routeMode: "straight" })
    });
  }

  return (
    <main className="appShell">
      <section className="topBar" aria-label="Tourmap controls">
        <div className="brandBlock">
          <div className="brandMark">
            <MapPinned size={18} />
          </div>
          <div>
            <h1>Tourmap</h1>
            <p>{loadState === "ready" ? `${filteredEvents.length} visible stops and routes` : "Travel map from Notion"}</p>
          </div>
        </div>

        <div className="rangeControls">
          <label>
            <span>Start</span>
            <input type="date" value={start} onChange={(event) => setStart(event.target.value)} />
          </label>
          <label>
            <span>End</span>
            <input type="date" value={end} onChange={(event) => setEnd(event.target.value)} />
          </label>
          <button className="primaryButton" onClick={() => loadTravel({ start, end })} disabled={loadState === "loading"}>
            <RefreshCw size={15} />
            Load
          </button>
        </div>

        <div className="statusStrip">
          <StatusItem icon={<Database size={14} />} active={Boolean(capabilities?.databaseConfigured)} label="Neon" />
          <StatusItem icon={<LocateFixed size={14} />} active={Boolean(capabilities?.geocoding)} label="Mapbox" />
        </div>
      </section>

      <section className="mapStage">
        {mapboxConfig ? (
          <TravelMap
            config={mapboxConfig}
            events={filteredEvents}
            selectedIds={selectedIds}
            onSelect={selectEvent}
          />
        ) : (
          <div className="mapFallback">Mapbox configuration is loading.</div>
        )}

        <aside className="detailPanel">
          {selectedEvent ? (
            <EventDetail event={selectedEvent} onRoadRoute={requestRoadRoute} onStraightLine={useStraightLine} />
          ) : (
            <div className="emptyDetail">No travel items in this date range.</div>
          )}
        </aside>
      </section>

      <section className="timelinePanel" aria-label="Travel timeline">
        <div className="timelineHeader">
          <div>
            <h2>Timeline</h2>
            <p>{formatRange(start, end)}</p>
          </div>
          <div className="tourJumpControls" aria-label="Timeline tours">
            {tourButtons.map((tour) => (
              <button
                key={tour.id}
                className={start === tour.start && end === tour.end ? "tourJump active" : "tourJump"}
                title={tour.title}
                onClick={() => applyRange({ start: tour.start, end: tour.end })}
              >
                <span>{formatTourButton(tour)}</span>
                <small>{formatShowCount(tourShowCounts.get(tour.id) ?? 0)}</small>
              </button>
            ))}
          </div>
          <div className="typeFilters">
            {(Object.keys(TYPE_LABELS) as TravelType[]).map((type) => {
              const Icon = iconForFilterType(type);
              const label = TYPE_LABELS[type];
              return (
                <button
                  key={type}
                  className={activeTypes[type] ? "typeChip active" : "typeChip"}
                  style={{ "--chip-color": TYPE_COLORS[type] } as React.CSSProperties}
                  title={label}
                  aria-label={`${label} filter`}
                  aria-pressed={activeTypes[type]}
                  onClick={() => setActiveTypes((current) => ({ ...current, [type]: !current[type] }))}
                >
                  <span className="typeChipDot" aria-hidden="true" />
                  <Icon size={15} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>

        <Timeline
          events={filteredEvents}
          selectedIds={selectedIds}
          focusEventId={timelineFocusId}
          onSelect={selectEvent}
          onSelectDate={selectDate}
        />
      </section>

      {loadState === "loading" && <div className="toast">Loading Notion travel data...</div>}
      {error && <div className="toast errorToast">{error}</div>}
    </main>
  );
}

function StatusItem({ icon, active, label }: { icon: React.ReactNode; active: boolean; label: string }) {
  return (
    <div className={active ? "statusItem active" : "statusItem"}>
      {icon}
      <span>{label}</span>
    </div>
  );
}

function firstMappableEvent(events: TravelEvent[]) {
  return events.find((event) => event.point || event.origin || event.destination) ?? null;
}

function eventsInRange(events: TravelEvent[], range: { start: string; end: string }) {
  return events
    .filter((event) => eventOverlapsRange(event, range))
    .sort((a, b) => eventSortValue(a) - eventSortValue(b));
}

function eventOverlapsRange(event: TravelEvent, range: { start: string; end: string }) {
  const startKey = eventDateKey(event.start);
  if (!startKey) return false;
  const endKey = eventDateKey(event.end) ?? startKey;
  return startKey <= range.end && endKey >= range.start;
}

function eventCoordinates(event: TravelEvent) {
  const coordinates = [];
  if (event.routeGeometry?.coordinates?.length) {
    coordinates.push(...event.routeGeometry.coordinates);
  } else {
    if (event.point) coordinates.push(event.point);
    if (event.origin) coordinates.push(event.origin);
    if (event.destination) coordinates.push(event.destination);
  }
  return coordinates as [number, number][];
}

function pointPadding() {
  return { top: 130, right: 500, bottom: 130, left: 130 };
}

function routePadding(isMultiSelect: boolean) {
  return {
    top: 110,
    right: isMultiSelect ? 440 : 500,
    bottom: 110,
    left: 110
  };
}

function TravelMap({
  config,
  events,
  selectedIds,
  onSelect
}: {
  config: TravelApiResponse["mapbox"];
  events: TravelEvent[];
  selectedIds: string[];
  onSelect: (id: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const fittedEventSetRef = useRef("");
  const routeAnimationFrameRef = useRef<number | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const eventSetKey = useMemo(() => events.map((event) => event.id).join("|"), [events]);

  const routeFeatures = useMemo<GeoJSON.Feature[]>(() => {
    return events
      .filter((event) => event.routeGeometry)
      .map((event) => ({
        type: "Feature",
        id: event.id,
        properties: {
          id: event.id,
          type: event.type,
          title: event.title,
          selected: selectedIds.includes(event.id),
          routeMode: event.routeMode
        },
        geometry: event.routeGeometry!
      }));
  }, [events, selectedIds]);

  const pointFeatures = useMemo<GeoJSON.Feature[]>(() => {
    return events
      .filter((event) => event.point || event.origin || event.destination)
      .flatMap((event) => {
        if (event.point) {
          return [
            {
              type: "Feature" as const,
              id: event.id,
              properties: {
                id: event.id,
                type: event.type,
                title: event.title,
                selected: selectedIds.includes(event.id)
              },
              geometry: {
                type: "Point" as const,
                coordinates: event.point
              }
            }
          ];
        }

        return [event.origin, event.destination].filter(Boolean).map((coordinates, index) => ({
          type: "Feature" as const,
          id: `${event.id}-${index}`,
          properties: {
            id: event.id,
            type: event.type,
            title: event.title,
            selected: selectedIds.includes(event.id)
          },
          geometry: {
            type: "Point" as const,
            coordinates: coordinates!
          }
        }));
      });
  }, [events, selectedIds]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    mapboxgl.accessToken = config.accessToken;
    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: config.styleUrl,
      center: [-86.78, 36.17],
      zoom: 4.2,
      attributionControl: false
    });

    map.addControl(new mapboxgl.NavigationControl({ visualizePitch: true }), "top-left");
    map.addControl(new mapboxgl.AttributionControl({ compact: true }), "bottom-right");
    mapRef.current = map;

    map.on("load", () => {
      map.addSource("routes", { type: "geojson", data: featureCollection([]) });
      map.addSource("points", { type: "geojson", data: featureCollection([]) });

      map.addLayer({
        id: "routes-base",
        type: "line",
        source: "routes",
        filter: ["!", ["match", ["get", "type"], ["drive", "flight"], true, false]],
        layout: {
          "line-cap": "round",
          "line-join": "round"
        },
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["case", ["get", "selected"], 5, 3],
          "line-opacity": ["case", ["get", "selected"], 1, 0.25]
        }
      });

      map.addLayer({
        id: "ant-route-background",
        type: "line",
        source: "routes",
        filter: ["match", ["get", "type"], ["drive", "flight"], true, false],
        layout: {
          "line-cap": "round",
          "line-join": "round"
        },
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["case", ["get", "selected"], 5.5, 4],
          "line-opacity": ["case", ["get", "selected"], 0.32, 0.08]
        }
      });

      map.addLayer({
        id: "ant-route-static-dots",
        type: "line",
        source: "routes",
        filter: ["match", ["get", "type"], ["drive", "flight"], true, false],
        layout: {
          "line-cap": "round",
          "line-join": "round"
        },
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["case", ["get", "selected"], 5.5, 4],
          "line-opacity": ["case", ["get", "selected"], 0, 0.25],
          "line-dasharray": ["literal", [0, 3.1, 0.35]]
        }
      });

      map.addLayer({
        id: "ant-route-selected-dots",
        type: "line",
        source: "routes",
        filter: [
          "all",
          ["match", ["get", "type"], ["drive", "flight"], true, false],
          ["==", ["get", "selected"], true]
        ],
        layout: {
          "line-cap": "round",
          "line-join": "round"
        },
        paint: {
          "line-color": ["get", "color"],
          "line-width": 5.5,
          "line-opacity": 1,
          "line-dasharray": ["literal", ANT_DASH_SEQUENCE[0]]
        }
      });

      map.addLayer({
        id: "route-arrows",
        type: "symbol",
        source: "routes",
        filter: ["!", ["match", ["get", "type"], ["drive", "flight"], true, false]],
        layout: {
          "symbol-placement": "line",
          "symbol-spacing": 80,
          "text-field": ">",
          "text-size": ["case", ["get", "selected"], 18, 13],
          "text-keep-upright": false,
          "text-rotation-alignment": "map"
        },
        paint: {
          "text-color": ["get", "color"],
          "text-opacity": ["case", ["get", "selected"], 1, 0.25],
          "text-halo-color": "#10151d",
          "text-halo-width": 1.2
        }
      });

      let routeDashStep = 0;
      const animateRouteDash = (timestamp: number) => {
        const nextStep = Math.floor((timestamp / 32) % ANT_DASH_SEQUENCE.length);
        if (nextStep !== routeDashStep && map.getLayer("ant-route-selected-dots")) {
          map.setPaintProperty("ant-route-selected-dots", "line-dasharray", ANT_DASH_SEQUENCE[nextStep]);
          routeDashStep = nextStep;
        }
        routeAnimationFrameRef.current = window.requestAnimationFrame(animateRouteDash);
      };
      routeAnimationFrameRef.current = window.requestAnimationFrame(animateRouteDash);

      map.addLayer({
        id: "points-halo",
        type: "circle",
        source: "points",
        paint: {
          "circle-radius": ["case", ["get", "selected"], 17, 12],
          "circle-color": "#10151d",
          "circle-opacity": ["case", ["get", "selected"], 0.85, 0]
        }
      });

      map.addLayer({
        id: "points",
        type: "circle",
        source: "points",
        paint: {
          "circle-radius": ["case", ["get", "selected"], 9, 6],
          "circle-color": ["get", "color"],
          "circle-opacity": ["case", ["get", "selected"], 1, ["==", ["get", "type"], "show"], 0.5, 0.25],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-opacity": ["case", ["get", "selected"], 1, 0],
          "circle-stroke-width": ["case", ["get", "selected"], 3, 1.5]
        }
      });

      map.on("click", "points", (event) => {
        const id = event.features?.[0]?.properties?.id;
        if (id) onSelect(String(id));
      });

      map.on("click", "routes-base", (event) => {
        const id = event.features?.[0]?.properties?.id;
        if (id) onSelect(String(id));
      });

      map.on("click", "ant-route-background", (event) => {
        const id = event.features?.[0]?.properties?.id;
        if (id) onSelect(String(id));
      });

      map.on("click", "ant-route-static-dots", (event) => {
        const id = event.features?.[0]?.properties?.id;
        if (id) onSelect(String(id));
      });

      map.on("click", "ant-route-selected-dots", (event) => {
        const id = event.features?.[0]?.properties?.id;
        if (id) onSelect(String(id));
      });

      map.on("mouseenter", "points", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "points", () => {
        map.getCanvas().style.cursor = "";
      });

      setMapReady(true);
    });

    return () => {
      if (routeAnimationFrameRef.current) {
        window.cancelAnimationFrame(routeAnimationFrameRef.current);
        routeAnimationFrameRef.current = null;
      }
      setMapReady(false);
      map.remove();
      mapRef.current = null;
    };
  }, [config, onSelect]);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;

    const routes = routeFeatures.map((feature) => ({
      ...feature,
      properties: {
        ...feature.properties,
        color: TYPE_COLORS[feature.properties?.type as TravelType] ?? TYPE_COLORS.unknown
      }
    }));
    const points = pointFeatures.map((feature) => ({
      ...feature,
      properties: {
        ...feature.properties,
        color: TYPE_COLORS[feature.properties?.type as TravelType] ?? TYPE_COLORS.unknown
      }
    }));

    const routeSource = map.getSource("routes") as mapboxgl.GeoJSONSource | undefined;
    const pointSource = map.getSource("points") as mapboxgl.GeoJSONSource | undefined;
    routeSource?.setData(featureCollection(routes));
    pointSource?.setData(featureCollection(points));
  }, [mapReady, pointFeatures, routeFeatures]);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || !events.length || fittedEventSetRef.current === eventSetKey) return;

    fittedEventSetRef.current = eventSetKey;
    const bounds = boundsForEvents(events);
    if (bounds) {
      map.fitBounds(
        new LngLatBounds([bounds.west, bounds.south], [bounds.east, bounds.north]),
        { padding: { top: 80, bottom: 80, left: 90, right: 420 }, duration: 900, maxZoom: 9 }
      );
    }
  }, [events, eventSetKey, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || !selectedIds.length) return;

    const selectedEvents = selectedIds
      .map((id) => events.find((event) => event.id === id))
      .filter(Boolean) as TravelEvent[];
    const points = selectedEvents.flatMap(eventCoordinates);
    if (!points.length) return;

    if (points.length === 1) {
      map.easeTo({
        center: points[0],
        zoom: Math.max(map.getZoom(), 10.5),
        duration: 650,
        padding: pointPadding()
      });
      return;
    }

    const bounds = points.reduce((acc, point) => acc.extend(point), new LngLatBounds(points[0], points[0]));
    const hasRoute = selectedEvents.some((event) => event.origin && event.destination);
    map.fitBounds(bounds, {
      padding: hasRoute ? routePadding(selectedEvents.length > 1) : pointPadding(),
      duration: 750,
      maxZoom: hasRoute ? 10 : 12
    });
  }, [events, mapReady, selectedIds]);

  return <div ref={containerRef} className="mapCanvas" />;
}

function EventDetail({
  event,
  onRoadRoute,
  onStraightLine
}: {
  event: TravelEvent;
  onRoadRoute: (event: TravelEvent) => void;
  onStraightLine: (event: TravelEvent) => void;
}) {
  const isRoute = Boolean(event.origin && event.destination);
  const canRequestRoadRoute = isRoute && (event.type === "drive" || event.type === "train");
  const Icon = iconForType(event.type);

  return (
    <div className="detailInner">
      <div className="detailType" style={{ "--accent": TYPE_COLORS[event.type] } as React.CSSProperties}>
        <Icon size={17} />
        <span>{TYPE_LABELS[event.type]}</span>
      </div>
      <h2>{event.title}</h2>
      <div className="detailMeta">
        <span>{formatDateTime(event.start)}</span>
        {event.end && <span>{formatDateTime(event.end)}</span>}
      </div>

      <dl>
        {event.status && (
          <>
            <dt>Status</dt>
            <dd>{event.status}</dd>
          </>
        )}
        {event.carrierHotel && (
          <>
            <dt>Carrier / Hotel</dt>
            <dd>{event.carrierHotel}</dd>
          </>
        )}
        {event.address && (
          <>
            <dt>Address</dt>
            <dd>{event.address}</dd>
          </>
        )}
        {event.flightNumber && (
          <>
            <dt>Flight</dt>
            <dd>{event.flightNumber}</dd>
          </>
        )}
        {event.confirmationNumber && (
          <>
            <dt>Confirmation</dt>
            <dd>{event.confirmationNumber}</dd>
          </>
        )}
      </dl>

      {event.notes && <p className="notes">{event.notes}</p>}

      {canRequestRoadRoute && (
        <div className="routeActions">
          <button className={event.routeMode === "directions" ? "primaryButton wide" : "secondaryButton wide"} onClick={() => onRoadRoute(event)}>
            <Route size={15} />
            {event.routeCacheStatus === "live" ? "Use fetched road route" : event.routeCacheStatus === "cached" ? "Use saved road route" : "Get road route"}
          </button>
          <button className="secondaryButton wide" onClick={() => onStraightLine(event)}>
            <CircleDot size={15} />
            Use straight line
          </button>
        </div>
      )}

      {event.needsGeocode && <p className="quietCallout">No coordinates resolved yet. Neon will cache corrected locations once connected.</p>}
    </div>
  );
}

function Timeline({
  events,
  selectedIds,
  focusEventId,
  onSelect,
  onSelectDate
}: {
  events: TravelEvent[];
  selectedIds: string[];
  focusEventId: string | null;
  onSelect: (id: string, additive?: boolean) => void;
  onSelectDate: (date: string) => void;
}) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const timelineColumns = useMemo(() => buildTimelineColumns(events), [events]);
  const columnWidths = useMemo(() => timelineColumns.map(() => TIMELINE_DAY_WIDTH), [timelineColumns]);
  const columns = useMemo(
    () => `${TIMELINE_LANE_HEAD_WIDTH}px ${columnWidths.map((width) => `${width}px`).join(" ")}`,
    [columnWidths]
  );
  const [visibleWindow, setVisibleWindow] = useState({ startIndex: 0, endIndex: 0, viewportLeft: 0, viewportRight: 0 });

  const updateVisibleWindow = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller || !timelineColumns.length) return;

    const visibleStart = Math.max(
      0,
      Math.floor((scroller.scrollLeft - TIMELINE_LANE_HEAD_WIDTH) / TIMELINE_DAY_WIDTH)
    );
    const visibleEnd = Math.min(
      timelineColumns.length - 1,
      Math.ceil((scroller.scrollLeft + scroller.clientWidth - TIMELINE_LANE_HEAD_WIDTH) / TIMELINE_DAY_WIDTH)
    );
    const viewportLeft = scroller.scrollLeft + TIMELINE_LANE_HEAD_WIDTH;
    const viewportRight = scroller.scrollLeft + scroller.clientWidth;

    setVisibleWindow((current) =>
      current.startIndex === visibleStart &&
      current.endIndex === visibleEnd &&
      current.viewportLeft === viewportLeft &&
      current.viewportRight === viewportRight
        ? current
        : { startIndex: visibleStart, endIndex: visibleEnd, viewportLeft, viewportRight }
    );
  }, [timelineColumns.length]);

  useEffect(() => {
    updateVisibleWindow();
  }, [timelineColumns.length, updateVisibleWindow]);

  useEffect(() => {
    if (!focusEventId || !scrollerRef.current) return;

    const target = scrollerRef.current.querySelector<HTMLElement>(`[data-event-id="${focusEventId}"]`);
    if (target) {
      scrollerRef.current.scrollTo({
        left: Math.max(0, target.offsetLeft - 152),
        top: 0,
        behavior: "smooth"
      });
      return;
    }

    const focusedEvent = events.find((event) => event.id === focusEventId);
    const focusedDateKey = eventDateKey(focusedEvent?.start ?? null);
    const focusedIndex = focusedDateKey ? columnIndexForDate(timelineColumns, focusedDateKey) : null;
    if (focusedIndex == null) return;
    scrollerRef.current.scrollTo({
      left: Math.max(0, TIMELINE_LANE_HEAD_WIDTH + focusedIndex * TIMELINE_DAY_WIDTH - 152),
      top: 0,
      behavior: "smooth"
    });
  }, [events, focusEventId, timelineColumns]);

  const lanes = useMemo(
    () =>
      TIMELINE_LANES.map((lane) => ({
        ...lane,
        placements: packTimelineEvents(events.filter((event) => timelineLaneForType(event.type) === lane.id), timelineColumns)
      })),
    [events, timelineColumns]
  );

  if (!events.length) return <div className="emptyTimeline">No events found.</div>;

  return (
    <div ref={scrollerRef} className="timelineScroller" onScroll={updateVisibleWindow}>
      <div className="timelineGrid" style={{ minWidth: `${TIMELINE_LANE_HEAD_WIDTH + columnWidths.reduce((total, width) => total + width, 0)}px` }}>
        <div className="timelineDateHeader" style={{ gridTemplateColumns: columns }}>
          <div className="timelineLaneHead">All items</div>
          {timelineColumns.map((column) => (
            <button
              type="button"
              key={column.key}
              className={`timelineDayHead${column.isToday ? " today" : ""}`}
              onClick={() => onSelectDate(column.startKey)}
              aria-label={`Select events for ${column.label}`}
            >
              <span>{column.weekday}</span>
              <strong>{column.label}</strong>
            </button>
          ))}
        </div>

        {lanes.map((lane) => {
          const visiblePlacements = lane.placements.filter((placement) =>
            placementIsVisible(placement, visibleWindow)
          );
          const trackCount = visiblePlacements.length
            ? Math.max(...visiblePlacements.map((placement) => placement.trackIndex + 1))
            : 0;
          const rowCount = Math.max(1, trackCount);
          return (
            <div
              key={lane.id}
              className={trackCount ? "timelineLane" : "timelineLane empty"}
              style={{
                gridTemplateColumns: columns,
                gridTemplateRows: trackCount ? `repeat(${trackCount}, 34px)` : "18px"
              }}
            >
              <div className="timelineLaneLabel" style={{ gridRow: `1 / span ${rowCount}` }}>
                <lane.icon size={17} />
                <span>{lane.label}</span>
              </div>

              {timelineColumns.map((column, index) => (
                <div
                  key={`${lane.id}-${column.key}`}
                  className={`timelineDayCell${column.isToday ? " today" : ""}`}
                  style={{ gridColumn: index + 2, gridRow: `1 / span ${rowCount}` }}
                />
              ))}

              {visiblePlacements.map((placement) => {
                  const Icon = iconForType(placement.event.type);
                  return (
                    <button
                      key={placement.event.id}
                      data-event-id={placement.event.id}
                      className={selectedIds.includes(placement.event.id) ? "timelineEvent selected" : "timelineEvent"}
                      style={
                        {
                          "--accent": TYPE_COLORS[placement.event.type],
                          gridColumn: `${placement.startIndex + 2} / ${placement.endIndex + 3}`,
                          gridRow: placement.trackIndex + 1
                        } as React.CSSProperties
                      }
                      onClick={(clickEvent) =>
                        onSelect(placement.event.id, clickEvent.ctrlKey || clickEvent.metaKey || clickEvent.shiftKey)
                      }
                      title={placement.event.title}
                    >
                      <Icon size={14} />
                      <span className="timelineEventTitle">{timelineEventTitle(placement.event)}</span>
                      <span className="timelineEventMeta">{timelineEventMeta(placement.event)}</span>
                    </button>
                  );
                })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

type TimelineLaneId = "movement" | "hotel" | "show" | "other";

const TIMELINE_LANE_HEAD_WIDTH = 132;
const TIMELINE_DAY_WIDTH = 142;

const TIMELINE_LANES: Array<{ id: TimelineLaneId; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { id: "movement", label: "Travel", icon: Route },
  { id: "hotel", label: "Stays", icon: Bed },
  { id: "show", label: "Shows", icon: Mic2 },
  { id: "other", label: "Other", icon: CalendarDays }
];

function timelineLaneForType(type: TravelType): TimelineLaneId {
  if (type === "drive" || type === "flight" || type === "train") return "movement";
  if (type === "hotel") return "hotel";
  if (type === "show") return "show";
  return "other";
}

type TimelineColumn = {
  key: string;
  startKey: string;
  endKey: string;
  weekday: string;
  label: string;
  isToday: boolean;
};

function buildTimelineColumns(events: TravelEvent[]): TimelineColumn[] {
  const eventDates = Array.from(
    new Set(events.flatMap((event) => [eventDateKey(event.start), eventDateKey(event.end)]).filter(Boolean) as string[])
  ).sort();
  if (!eventDates.length) return [];

  const columns: TimelineColumn[] = [];
  let cursor = parseDisplayDate(eventDates[0]);
  const finalDate = parseDisplayDate(eventDates.at(-1)!);

  while (cursor <= finalDate) {
    const dateKey = localDateString(cursor);
    columns.push({
      key: dateKey,
      startKey: dateKey,
      endKey: dateKey,
      weekday: new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(cursor).toUpperCase(),
      label: formatCompactDate(dateKey),
      isToday: todayWithinColumn(dateKey, dateKey)
    });
    cursor = addDays(cursor, 1);
  }

  return columns;
}

function packTimelineEvents(events: TravelEvent[], columns: TimelineColumn[]) {
  const placements = events
    .map((event) => {
      const startKey = eventDateKey(event.start);
      if (!startKey) return null;
      const startIndex = columnIndexForDate(columns, startKey);
      if (startIndex == null) return null;
      const rawEndIndex = event.end ? columnIndexForDate(columns, eventDateKey(event.end) ?? startKey) : startIndex;
      const endIndex = Math.max(startIndex, rawEndIndex ?? startIndex);
      return { event, startIndex, endIndex };
    })
    .filter(Boolean)
    .sort((a, b) => eventSortValue(a!.event) - eventSortValue(b!.event) || a!.endIndex - b!.endIndex) as Array<{
      event: TravelEvent;
      startIndex: number;
      endIndex: number;
    }>;

  const tracks: Array<Array<(typeof placements)[number] & { trackIndex: number }>> = [];
  const trackEnds: number[] = [];
  placements.forEach((placement) => {
    const trackIndex = trackEnds.findIndex((endIndex) => placement.startIndex > endIndex);
    const nextTrack = trackIndex === -1 ? tracks.length : trackIndex;
    if (!tracks[nextTrack]) tracks[nextTrack] = [];
    tracks[nextTrack].push({ ...placement, trackIndex: nextTrack });
    trackEnds[nextTrack] = placement.endIndex;
  });

  return tracks.flat();
}

function placementIsVisible(
  placement: { startIndex: number; endIndex: number },
  viewport: { viewportLeft: number; viewportRight: number }
) {
  const placementLeft = TIMELINE_LANE_HEAD_WIDTH + placement.startIndex * TIMELINE_DAY_WIDTH + 6;
  const placementRight = TIMELINE_LANE_HEAD_WIDTH + (placement.endIndex + 1) * TIMELINE_DAY_WIDTH - 6;
  return placementRight > viewport.viewportLeft && placementLeft < viewport.viewportRight;
}

function columnIndexForDate(columns: TimelineColumn[], dateKey: string) {
  const index = columns.findIndex((column) => dateKey >= column.startKey && dateKey <= column.endKey);
  return index === -1 ? null : index;
}

function addDays(date: Date, days: number) {
  const nextDate = new Date(date);
  nextDate.setDate(nextDate.getDate() + days);
  return nextDate;
}

function todayWithinColumn(startKey: string, endKey: string) {
  const today = localDateString(new Date());
  return today >= startKey && today <= endKey;
}

function eventDateKey(value: string | null) {
  if (!value) return null;
  return localDateString(parseDisplayDate(value));
}

function eventSortValue(event: TravelEvent) {
  return event.start ? parseDisplayDate(event.start).getTime() : Number.MAX_SAFE_INTEGER;
}

function timelineEventTitle(event: TravelEvent) {
  return event.title.replace(/^[^\p{L}\p{N}]+/u, "").trim() || event.title;
}

function timelineEventMeta(event: TravelEvent) {
  if (event.routeGeometry) return event.type === "drive" || event.type === "train" ? event.routeMode === "directions" ? "road route" : "straight" : "flight";
  if (event.start?.includes("T")) {
    return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(parseDisplayDate(event.start));
  }
  return TYPE_LABELS[event.type];
}

function iconForType(type: TravelType) {
  if (type === "flight") return Plane;
  if (type === "train") return TrainFront;
  if (type === "drive") return Route;
  if (type === "hotel" || type === "show") return MapPinned;
  return CalendarDays;
}

function iconForFilterType(type: TravelType) {
  if (type === "hotel") return Bed;
  if (type === "show") return Mic2;
  return iconForType(type);
}

function formatDateTime(value: string | null) {
  if (!value) return "No date";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: value.includes("T") ? "numeric" : undefined,
    minute: value.includes("T") ? "2-digit" : undefined
  }).format(parseDisplayDate(value));
}

function formatShortDate(value: string | null) {
  if (!value) return "--";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(parseDisplayDate(value));
}

function formatRange(start: string, end: string) {
  return `${formatShortDate(start)} - ${formatShortDate(end)}`;
}

function formatTourButton(tour: TourRange) {
  return `${formatCompactDate(tour.start)} - ${formatCompactDate(tour.end)}`;
}

function formatShowCount(count: number) {
  return `${count} ${count === 1 ? "show" : "shows"}`;
}

function initialRangeForEvents(events: TravelEvent[], tours: TourRange[], today: string): DateRange | null {
  const todayRange = { start: today, end: today };
  if (eventsInRange(events, todayRange).length) return todayRange;

  const initialTour = tourForDate(tours, today);
  return initialTour ? { start: initialTour.start, end: initialTour.end } : null;
}

function tourForDate(tours: TourRange[], date: string) {
  const sortedTours = [...tours].sort((a, b) => a.start.localeCompare(b.start));
  return sortedTours.find((tour) => tour.start <= date && tour.end >= date) ?? sortedTours.find((tour) => tour.start > date) ?? null;
}

function formatCompactDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(parseDisplayDate(value));
}

function localDateString(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDisplayDate(value: string) {
  if (value.includes("T")) return new Date(value);
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}
