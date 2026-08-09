import { describe, UpstreamServiceError } from "./errors";
import type { CoffeeCandidate } from "./types";

const SERVICE = "Google Places";

const PLACES_SEARCH_URL = "https://places.googleapis.com/v1/places:searchText";

// Field mask keeps the response (and billing SKU) scoped to what we use.
const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.rating",
  "places.userRatingCount",
  "places.priceLevel",
  "places.currentOpeningHours.openNow",
  "places.regularOpeningHours.weekdayDescriptions",
  "places.editorialSummary",
  "places.reviews",
  "places.googleMapsUri",
].join(",");

interface PlacesTextSearchResponse {
  places?: Array<{
    id: string;
    displayName?: { text: string };
    formattedAddress?: string;
    location?: { latitude: number; longitude: number };
    rating?: number;
    userRatingCount?: number;
    priceLevel?: string;
    currentOpeningHours?: { openNow?: boolean };
    regularOpeningHours?: { weekdayDescriptions?: string[] };
    editorialSummary?: { text?: string };
    reviews?: Array<{ text?: { text?: string }; rating?: number }>;
    googleMapsUri?: string;
  }>;
}

export async function searchCoffeeShops(
  neighborhood: string,
  city: string,
): Promise<CoffeeCandidate[]> {
  const apiKey = process.env.GOOGLE_MAPS_SERVER_KEY;
  if (!apiKey) throw new Error("GOOGLE_MAPS_SERVER_KEY is not set");

  let res: Response;
  try {
    res = await fetch(PLACES_SEARCH_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": FIELD_MASK,
      },
      body: JSON.stringify({
        textQuery: `specialty coffee roaster or cafe in ${neighborhood}, ${city}`,
        pageSize: 15,
      }),
    });
  } catch (error) {
    throw new UpstreamServiceError(
      SERVICE,
      `Places text search could not be reached: ${describe(error)}`,
      { cause: error },
    );
  }

  if (!res.ok) {
    const body = await res.text().catch(() => "<unreadable body>");
    throw new UpstreamServiceError(
      SERVICE,
      `Places text search failed (${res.status}): ${body}`,
      { status: res.status },
    );
  }

  let data: PlacesTextSearchResponse;
  try {
    data = (await res.json()) as PlacesTextSearchResponse;
  } catch (error) {
    throw new UpstreamServiceError(
      SERVICE,
      `Places text search returned a non-JSON body: ${describe(error)}`,
      { status: res.status, cause: error },
    );
  }

  const places = data.places ?? [];
  const usable = places.filter((p) => p.location && p.displayName);
  if (usable.length < places.length) {
    console.warn(
      `Dropped ${places.length - usable.length} place(s) missing a name or coordinates`,
    );
  }

  return usable.map((p) => ({
    placeId: p.id,
    name: p.displayName!.text,
    address: p.formattedAddress ?? "",
    lat: p.location!.latitude,
    lng: p.location!.longitude,
    rating: p.rating,
    ratingCount: p.userRatingCount,
    priceLevel: p.priceLevel,
    openNow: p.currentOpeningHours?.openNow,
    hours: p.regularOpeningHours?.weekdayDescriptions,
    editorialSummary: p.editorialSummary?.text,
    // Review text is the "coffee nerd signal" source: single-origin,
    // pour-over, roaster mentions etc. get surfaced to the ranking model.
    reviewSnippets: (p.reviews ?? [])
      .map((r) => r.text?.text?.slice(0, 300) ?? "")
      .filter(Boolean)
      .slice(0, 4),
    googleMapsUri: p.googleMapsUri,
  }));
}
