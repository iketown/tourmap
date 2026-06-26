export type TravelType = "hotel" | "show" | "drive" | "flight" | "train" | "unknown";

export type LngLat = [number, number];

export type RouteMode = "straight" | "directions";

export type TravelEvent = {
  id: string;
  title: string;
  type: TravelType;
  status: string | null;
  source: string | null;
  sourceId: string | null;
  start: string | null;
  end: string | null;
  notes: string | null;
  address: string | null;
  carrierHotel: string | null;
  flightNumber: string | null;
  confirmationNumber: string | null;
  googleMapsLink: string | null;
  origin?: LngLat;
  destination?: LngLat;
  point?: LngLat;
  routeMode: RouteMode;
  routeGeometry?: GeoJSON.LineString;
  routeCacheStatus: "none" | "cached" | "live";
  needsGeocode?: boolean;
  locationLabel?: string | null;
};

export type TravelApiResponse = {
  events: TravelEvent[];
  mapbox: {
    styleUrl: string;
    accessToken: string;
  };
  capabilities: {
    databaseConfigured: boolean;
    routeCaching: boolean;
    geocoding: boolean;
    directions: boolean;
  };
  dateRange: {
    start: string | null;
    end: string | null;
  };
};

export type TourRange = {
  id: string;
  title: string;
  start: string;
  end: string;
  dayCount: number;
};

export type ToursApiResponse = {
  tours: TourRange[];
  capabilities: {
    toursConfigured: boolean;
  };
  error?: string;
};
