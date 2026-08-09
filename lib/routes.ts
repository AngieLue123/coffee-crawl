import { UPSTREAM_TIMEOUT_MS, UpstreamError } from "./upstream";

const ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes";

const FIELD_MASK = [
  "routes.duration",
  "routes.distanceMeters",
  "routes.polyline.encodedPolyline",
  "routes.legs.duration",
  "routes.legs.distanceMeters",
].join(",");

export interface WalkingLeg {
  minutes: number;
  meters: number;
}

export interface WalkingRoute {
  legs: WalkingLeg[];
  totalMinutes: number;
  totalMeters: number;
  polyline?: string;
}

interface ComputeRoutesResponse {
  routes?: Array<{
    duration?: string;
    distanceMeters?: number;
    polyline?: { encodedPolyline?: string };
    legs?: Array<{ duration?: string; distanceMeters?: number }>;
  }>;
}

/** Durations come back as protobuf strings like "372s". */
function parseSeconds(duration: string | undefined): number {
  if (!duration) return 0;
  return Number.parseFloat(duration.replace("s", "")) || 0;
}

const waypoint = (p: { lat: number; lng: number }) => ({
  location: { latLng: { latitude: p.lat, longitude: p.lng } },
});

/**
 * Walking route through the stops in the order given. Returns one leg per
 * hop, so legs[i] is the walk from stops[i] to stops[i + 1].
 */
export async function walkingRoute(
  stops: Array<{ lat: number; lng: number }>,
): Promise<WalkingRoute> {
  if (stops.length < 2) {
    return { legs: [], totalMinutes: 0, totalMeters: 0 };
  }

  const apiKey = process.env.GOOGLE_MAPS_SERVER_KEY;
  if (!apiKey) throw new Error("GOOGLE_MAPS_SERVER_KEY is not set");

  const res = await fetch(ROUTES_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": FIELD_MASK,
    },
    body: JSON.stringify({
      origin: waypoint(stops[0]),
      destination: waypoint(stops[stops.length - 1]),
      intermediates: stops.slice(1, -1).map(waypoint),
      travelMode: "WALK",
    }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new UpstreamError("Routes computeRoutes", res.status, await res.text());
  }

  const data = (await res.json()) as ComputeRoutesResponse;
  const route = data.routes?.[0];
  if (!route) return { legs: [], totalMinutes: 0, totalMeters: 0 };

  const legs: WalkingLeg[] = (route.legs ?? []).map((leg) => ({
    minutes: Math.round(parseSeconds(leg.duration) / 60),
    meters: leg.distanceMeters ?? 0,
  }));

  return {
    legs,
    totalMinutes: Math.round(parseSeconds(route.duration) / 60),
    totalMeters: route.distanceMeters ?? 0,
    polyline: route.polyline?.encodedPolyline,
  };
}
