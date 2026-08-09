import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { searchCoffeeShops } from "@/lib/places";

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200 });

const fullPlace = {
  id: "place-1",
  displayName: { text: "Sightglass" },
  formattedAddress: "270 7th St, San Francisco",
  location: { latitude: 37.7765, longitude: -122.4089 },
  rating: 4.4,
  userRatingCount: 2100,
  priceLevel: "PRICE_LEVEL_MODERATE",
  currentOpeningHours: { openNow: true },
  regularOpeningHours: { weekdayDescriptions: ["Monday: 7 AM – 5 PM"] },
  editorialSummary: { text: "Airy roastery cafe." },
  reviews: [
    { text: { text: "Great single-origin pour-over." } },
    { text: { text: "Solid espresso." } },
  ],
  googleMapsUri: "https://maps.google.com/?cid=1",
};

describe("searchCoffeeShops", () => {
  beforeEach(() => {
    process.env.GOOGLE_MAPS_SERVER_KEY = "test-key";
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("throws when the server key is missing", async () => {
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
    await expect(searchCoffeeShops("Hayes Valley", "SF")).rejects.toThrow(
      "GOOGLE_MAPS_SERVER_KEY is not set",
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("queries the text search endpoint with the neighborhood and city", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse({ places: [] }));

    await searchCoffeeShops("Hayes Valley", "San Francisco, CA");

    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe("https://places.googleapis.com/v1/places:searchText");
    const headers = (init as RequestInit & {
      headers: Record<string, string>;
    }).headers;
    expect(headers["X-Goog-Api-Key"]).toBe("test-key");
    expect(headers["X-Goog-FieldMask"]).toContain("places.reviews");

    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.textQuery).toBe(
      "specialty coffee roaster or cafe in Hayes Valley, San Francisco, CA",
    );
    expect(body.pageSize).toBe(15);
  });

  it("throws with the status and body when the API fails", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response("bad key", { status: 403 }),
    );

    await expect(searchCoffeeShops("Hayes Valley", "SF")).rejects.toThrow(
      "Places text search failed (403): bad key",
    );
  });

  it("returns an empty list when the response has no places", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse({}));

    await expect(searchCoffeeShops("Hayes Valley", "SF")).resolves.toEqual([]);
  });

  it("maps a full place into a candidate", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse({ places: [fullPlace] }));

    await expect(searchCoffeeShops("SoMa", "SF")).resolves.toEqual([
      {
        placeId: "place-1",
        name: "Sightglass",
        address: "270 7th St, San Francisco",
        lat: 37.7765,
        lng: -122.4089,
        rating: 4.4,
        ratingCount: 2100,
        priceLevel: "PRICE_LEVEL_MODERATE",
        openNow: true,
        hours: ["Monday: 7 AM – 5 PM"],
        editorialSummary: "Airy roastery cafe.",
        reviewSnippets: [
          "Great single-origin pour-over.",
          "Solid espresso.",
        ],
        googleMapsUri: "https://maps.google.com/?cid=1",
      },
    ]);
  });

  it("drops places missing a location or display name", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({
        places: [
          fullPlace,
          { id: "no-location", displayName: { text: "Nowhere" } },
          { id: "no-name", location: { latitude: 1, longitude: 2 } },
        ],
      }),
    );

    const candidates = await searchCoffeeShops("SoMa", "SF");
    expect(candidates.map((c) => c.placeId)).toEqual(["place-1"]);
  });

  it("defaults an absent address and leaves optional fields undefined", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({
        places: [
          {
            id: "sparse",
            displayName: { text: "Corner Cart" },
            location: { latitude: 1, longitude: 2 },
          },
        ],
      }),
    );

    const [candidate] = await searchCoffeeShops("SoMa", "SF");
    expect(candidate).toMatchObject({
      address: "",
      reviewSnippets: [],
    });
    expect(candidate.rating).toBeUndefined();
    expect(candidate.openNow).toBeUndefined();
    expect(candidate.hours).toBeUndefined();
  });

  it("keeps at most four review snippets, truncated to 300 characters, dropping empty ones", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({
        places: [
          {
            ...fullPlace,
            reviews: [
              { text: { text: "a".repeat(400) } },
              { text: {} },
              {},
              { text: { text: "two" } },
              { text: { text: "three" } },
              { text: { text: "four" } },
              { text: { text: "five" } },
            ],
          },
        ],
      }),
    );

    const [candidate] = await searchCoffeeShops("SoMa", "SF");
    expect(candidate.reviewSnippets).toHaveLength(4);
    expect(candidate.reviewSnippets[0]).toHaveLength(300);
    expect(candidate.reviewSnippets.slice(1)).toEqual([
      "two",
      "three",
      "four",
    ]);
  });
});
