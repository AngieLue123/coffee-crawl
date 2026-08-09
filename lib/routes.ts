import { describe, UpstreamServiceError } from "./errors";

const SERVICE = "Google Routes";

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
  const seconds = Number.parseFloat(duration.replace("s", ""));
  if (!Number.isFinite(seconds)) {
    console.warn(`Unparseable duration from Routes API: ${duration}`);
    return 0;
  }
  return seconds;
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

  let res: Response;
  try {
    res = await fetch(ROUTES_URL, {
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
        languageCode: "en-US",
        units: "IMPERIAL",
      }),
    });
  } catch (error) {
    throw new UpstreamServiceError(
      SERVICE,
      `Routes computeRoutes could not be reached: ${describe(error)}`,
      { cause: error },
    );
  }

  if (!res.ok) {
    const body = await res.text().catch(() => "<unreadable body>");
    throw new UpstreamServiceError(
      SERVICE,
      `Routes computeRoutes failed (${res.status}): ${body}`,
      { status: res.status },
    );
  }

  let data: ComputeRoutesResponse;
  try {
    data = (await res.json()) as ComputeRoutesResponse;
  } catch (error) {
    throw new UpstreamServiceError(
      SERVICE,
      `Routes computeRoutes returned a non-JSON body: ${describe(error)}`,
      { status: res.status, cause: error },
    );
  }

  // An empty routes array means no walkable path was found. Returning zeroed
  // totals here would render as a crawl with no walking at all.
  const route = data.routes?.[0];
  if (!route) {
    throw new UpstreamServiceError(
      SERVICE,
      "Routes computeRoutes returned no walking route for these stops.",
      { status: res.status },
    );
  }

  const legs: WalkingLeg[] = (route.legs ?? []).map((leg) => ({
    minutes: Math.round(parseSeconds(leg.duration) / 60),
    meters: leg.distanceMeters ?? 0,
  }));

  if (legs.length !== stops.length - 1) {
    console.warn(
      `Routes API returned ${legs.length} leg(s) for ${stops.length} stops; some walking times will be missing`,
    );
  }

  return {
    legs,
    totalMinutes: Math.round(parseSeconds(route.duration) / 60),
    totalMeters: route.distanceMeters ?? 0,
    polyline: route.polyline?.encodedPolyline,
  };
}
