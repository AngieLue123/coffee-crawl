import { googleMapsPost } from "./googleApi";
import type { CoffeeCandidate, PlaceDetails } from "./types";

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
  const data = await googleMapsPost<PlacesTextSearchResponse>(
    PLACES_SEARCH_URL,
    FIELD_MASK,
    {
      textQuery: `specialty coffee roaster or cafe in ${neighborhood}, ${city}`,
      pageSize: 15,
    },
    "Places text search",
  );

  return (data.places ?? [])
    .filter((p) => p.location && p.displayName)
    .map((p) => ({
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

/** Narrows a candidate down to the place fields an itinerary stop exposes. */
export function placeDetails({
  placeId,
  name,
  address,
  lat,
  lng,
  rating,
  ratingCount,
  priceLevel,
  hours,
  googleMapsUri,
}: PlaceDetails): PlaceDetails {
  return {
    placeId,
    name,
    address,
    lat,
    lng,
    rating,
    ratingCount,
    priceLevel,
    hours,
    googleMapsUri,
  };
}
