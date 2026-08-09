import { NextResponse } from "next/server";
import { searchCoffeeShops } from "@/lib/places";
import { walkingRoute, type WalkingRoute } from "@/lib/routes";
import { curateCrawl } from "@/lib/curate";
import { isCapacityError } from "@/lib/upstream";
import type { CrawlItinerary, CrawlRequest, ItineraryStop } from "@/lib/types";

const MIN_STOPS = 2;
const MAX_STOPS = 5;
// A place name, not free-form text: the value is interpolated into the Places
// query and the curation prompt, both of which we pay for by the token.
const MAX_PLACE_LENGTH = 100;

const NO_ROUTE: WalkingRoute = { legs: [], totalMinutes: 0, totalMeters: 0 };

/** Untrusted JSON: a non-numeric stopCount must not reach the prompt as NaN. */
function clampStopCount(value: unknown): number {
  const requested = Number(value ?? MIN_STOPS + 1);
  if (!Number.isFinite(requested)) return MIN_STOPS + 1;
  return Math.min(Math.max(Math.trunc(requested), MIN_STOPS), MAX_STOPS);
}

// Places + Claude curation + Routes runs ~20s warm, but has been measured near
// 120s on a cold start. 300s is the default ceiling on every Vercel plan.
export const maxDuration = 300;

export async function POST(request: Request) {
  let body: CrawlRequest;
  try {
    body = (await request.json()) as CrawlRequest;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const neighborhood = body.neighborhood?.trim();
  if (!neighborhood) {
    return NextResponse.json(
      { error: "A starting neighborhood is required." },
      { status: 400 },
    );
  }

  const city = body.city?.trim() || "San Francisco, CA";
  if (
    neighborhood.length > MAX_PLACE_LENGTH ||
    city.length > MAX_PLACE_LENGTH
  ) {
    return NextResponse.json(
      { error: `Neighborhood and city must be under ${MAX_PLACE_LENGTH} characters.` },
      { status: 400 },
    );
  }

  const stopCount = clampStopCount(body.stopCount);

  try {
    const candidates = await searchCoffeeShops(neighborhood, city);
    if (candidates.length < MIN_STOPS) {
      return NextResponse.json(
        { error: `Not enough coffee shops found near ${neighborhood}.` },
        { status: 404 },
      );
    }

    const curated = await curateCrawl(
      candidates,
      neighborhood,
      city,
      Math.min(stopCount, candidates.length),
    );

    const byPlaceId = new Map(candidates.map((c) => [c.placeId, c]));
    // The model returns place IDs; drop any it hallucinated rather than
    // fabricating coordinates for a stop we can't map, and drop repeats, which
    // would otherwise render the same cafe twice under a duplicate React key.
    const seen = new Set<string>();
    const ordered = curated.stops
      .map((s) => ({ curated: s, place: byPlaceId.get(s.placeId) }))
      .filter((s): s is { curated: typeof s.curated; place: NonNullable<typeof s.place> } => {
        if (!s.place || seen.has(s.place.placeId)) return false;
        seen.add(s.place.placeId);
        return true;
      })
      // The stop count is a prompt instruction and a schema hint, neither of
      // which is a guarantee about what came back.
      .slice(0, stopCount);

    if (ordered.length < MIN_STOPS) {
      return NextResponse.json(
        { error: "Could not assemble a crawl from the available cafes." },
        { status: 502 },
      );
    }

    // The itinerary itself is still worth serving without walking times, so a
    // Routes failure degrades the response instead of failing the request.
    const route = await walkingRoute(
      ordered.map(({ place }) => ({ lat: place.lat, lng: place.lng })),
    ).catch((error: unknown) => {
      console.error("Routes failed; serving the crawl without walk times:", error);
      return NO_ROUTE;
    });

    if (route.legs.length && route.legs.length !== ordered.length - 1) {
      console.warn(
        `Routes returned ${route.legs.length} legs for ${ordered.length} stops`,
      );
    }

    const stops: ItineraryStop[] = ordered.map(({ curated: c, place }, i) => ({
      placeId: place.placeId,
      name: place.name,
      address: place.address,
      lat: place.lat,
      lng: place.lng,
      rating: place.rating,
      ratingCount: place.ratingCount,
      priceLevel: place.priceLevel,
      hours: place.hours,
      googleMapsUri: place.googleMapsUri,
      blurb: c.blurb,
      orderSuggestion: c.orderSuggestion,
      nerdNotes: c.nerdNotes || undefined,
      walkMinutesFromPrev: i === 0 ? undefined : route.legs[i - 1]?.minutes,
      walkMetersFromPrev: i === 0 ? undefined : route.legs[i - 1]?.meters,
    }));

    const itinerary: CrawlItinerary = {
      title: curated.title,
      intro: curated.intro,
      neighborhood,
      stops,
      totalWalkMinutes: route.totalMinutes,
      totalWalkMeters: route.totalMeters,
      polyline: route.polyline,
    };

    return NextResponse.json(itinerary);
  } catch (error) {
    console.error("Crawl planning failed:", error);

    // An upstream was overloaded or rate-limited even after its retries. That
    // is worth telling the user apart from a real failure, since trying again
    // shortly usually works.
    if (isCapacityError(error)) {
      return NextResponse.json(
        { error: "An upstream service is busy. Wait a moment and try again." },
        { status: 503 },
      );
    }

    // A timed-out fetch aborts rather than returning a status.
    if (error instanceof Error && error.name === "TimeoutError") {
      return NextResponse.json(
        { error: "Planning the crawl took too long. Please try again." },
        { status: 504 },
      );
    }

    // Upstream errors can carry API keys and raw provider payloads, so only
    // echo them back while developing.
    const detail =
      error instanceof Error ? error.message : "Failed to plan the crawl.";
    return NextResponse.json(
      {
        error:
          process.env.NODE_ENV === "production"
            ? "Could not plan a crawl right now. Please try again."
            : detail,
      },
      { status: 500 },
    );
  }
}
