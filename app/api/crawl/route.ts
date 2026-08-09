import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { searchCoffeeShops } from "@/lib/places";
import { walkingRoute } from "@/lib/routes";
import { curateCrawl } from "@/lib/curate";
import { checkRateLimit, clientKey } from "@/lib/rate-limit";
import {
  MAX_PLACE_NAME_LENGTH,
  cleanPlaceName,
  clampStopCount,
} from "@/lib/validation";
import type { CrawlItinerary, CrawlRequest, ItineraryStop } from "@/lib/types";

// The route fans out to paid APIs, so refuse bodies large enough to be abuse.
const MAX_BODY_BYTES = 4_000;

// Places + Claude curation + Routes runs ~20s warm, but has been measured near
// 120s on a cold start. 300s is the default ceiling on every Vercel plan.
export const maxDuration = 300;

export async function POST(request: Request) {
  const limit = checkRateLimit(clientKey(request));
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many crawl requests. Try again in a moment." },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSeconds) },
      },
    );
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Request body too large." }, { status: 413 });
  }

  let body: CrawlRequest;
  try {
    body = JSON.parse(raw) as CrawlRequest;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const neighborhood = cleanPlaceName(body.neighborhood);
  if (!neighborhood) {
    return NextResponse.json(
      {
        error: `A starting neighborhood is required (up to ${MAX_PLACE_NAME_LENGTH} characters).`,
      },
      { status: 400 },
    );
  }

  const cleanedCity = cleanPlaceName(body.city);
  if (body.city !== undefined && !cleanedCity) {
    return NextResponse.json(
      {
        error: `city must be a string of up to ${MAX_PLACE_NAME_LENGTH} characters.`,
      },
      { status: 400 },
    );
  }
  const city = cleanedCity ?? "San Francisco, CA";

  const stopCount = clampStopCount(body.stopCount);
  if (stopCount === undefined) {
    return NextResponse.json(
      { error: "stopCount must be an integer between 2 and 5." },
      { status: 400 },
    );
  }

  try {
    const candidates = await searchCoffeeShops(neighborhood, city);
    if (candidates.length < 2) {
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
    // fabricating coordinates for a stop we can't map.
    const ordered = curated.stops
      .map((s) => ({ curated: s, place: byPlaceId.get(s.placeId) }))
      .filter((s): s is { curated: typeof s.curated; place: NonNullable<typeof s.place> } =>
        Boolean(s.place),
      );

    if (ordered.length < 2) {
      return NextResponse.json(
        { error: "Could not assemble a crawl from the available cafes." },
        { status: 502 },
      );
    }

    const route = await walkingRoute(
      ordered.map(({ place }) => ({ lat: place.lat, lng: place.lng })),
    );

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

    // Claude was overloaded or rate-limited even after the SDK's retries.
    // That is worth telling the user apart from a real failure, since trying
    // again shortly usually works.
    if (error instanceof Anthropic.APIError) {
      const status = error.status ?? 0;
      if (status === 429 || status >= 500) {
        return NextResponse.json(
          { error: "Claude is busy right now. Wait a moment and try again." },
          { status: 503 },
        );
      }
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
