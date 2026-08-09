/** Place fields carried from Google Places through to the rendered stop. */
export interface PlaceDetails {
  placeId: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  rating?: number;
  ratingCount?: number;
  priceLevel?: string;
  hours?: string[];
  googleMapsUri?: string;
}

export interface CoffeeCandidate extends PlaceDetails {
  openNow?: boolean;
  editorialSummary?: string;
  reviewSnippets: string[];
}

export interface ItineraryStop extends PlaceDetails {
  blurb: string;
  orderSuggestion: string;
  nerdNotes?: string;
  // Walking leg from the previous stop (undefined for the first stop)
  walkMinutesFromPrev?: number;
  walkMetersFromPrev?: number;
}

export interface CrawlItinerary {
  title: string;
  intro: string;
  neighborhood: string;
  stops: ItineraryStop[];
  totalWalkMinutes: number;
  totalWalkMeters: number;
  polyline?: string;
}

export interface CrawlRequest {
  neighborhood: string;
  city?: string;
  stopCount?: number;
}
