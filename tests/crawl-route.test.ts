import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CoffeeCandidate } from "@/lib/types";

class MockAPIError extends Error {
  status: number | undefined;
  constructor(status: number | undefined, message = "api error") {
    super(message);
    this.status = status;
  }
}

vi.mock("@anthropic-ai/sdk", () => {
  class MockAnthropic {
    static APIError = MockAPIError;
  }
  return { default: MockAnthropic, APIError: MockAPIError };
});

const searchCoffeeShops = vi.fn();
const curateCrawl = vi.fn();
const walkingRoute = vi.fn();

vi.mock("@/lib/places", () => ({ searchCoffeeShops }));
vi.mock("@/lib/curate", () => ({ curateCrawl }));
vi.mock("@/lib/routes", () => ({ walkingRoute }));

const { POST } = await import("@/app/api/crawl/route");

const candidate = (placeId: string, name: string): CoffeeCandidate => ({
  placeId,
  name,
  address: `${name} address`,
  lat: 37.7,
  lng: -122.4,
  rating: 4.5,
  ratingCount: 100,
  priceLevel: "PRICE_LEVEL_MODERATE",
  hours: ["Monday: 7 AM – 5 PM"],
  reviewSnippets: [],
  googleMapsUri: `https://maps.google.com/${placeId}`,
});

const curatedStop = (placeId: string, nerdNotes = "Nerd notes.") => ({
  placeId,
  blurb: `${placeId} blurb`,
  orderSuggestion: "Cortado",
  nerdNotes,
});

const post = (body: unknown) =>
  POST(
    new Request("http://localhost/api/crawl", {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

describe("POST /api/crawl", () => {
  beforeEach(() => {
    searchCoffeeShops.mockReset();
    curateCrawl.mockReset();
    walkingRoute.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("rejects a body that isn't JSON", async () => {
    const res = await post("not json");
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "Invalid JSON body." });
  });

  it("rejects a missing or blank neighborhood", async () => {
    for (const body of [{}, { neighborhood: "   " }]) {
      const res = await post(body);
      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toEqual({
        error: "A starting neighborhood is required.",
      });
    }
    expect(searchCoffeeShops).not.toHaveBeenCalled();
  });

  it("404s when fewer than two cafes are found", async () => {
    searchCoffeeShops.mockResolvedValue([candidate("a", "A")]);

    const res = await post({ neighborhood: "Mission" });
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({
      error: "Not enough coffee shops found near Mission.",
    });
  });

  it("defaults the city and clamps the stop count into 2..5", async () => {
    searchCoffeeShops.mockResolvedValue([
      candidate("a", "A"),
      candidate("b", "B"),
      candidate("c", "C"),
    ]);
    curateCrawl.mockResolvedValue({
      title: "t",
      intro: "i",
      stops: [curatedStop("a"), curatedStop("b")],
    });
    walkingRoute.mockResolvedValue({
      legs: [{ minutes: 4, meters: 300 }],
      totalMinutes: 4,
      totalMeters: 300,
    });

    await post({ neighborhood: " Mission ", stopCount: 99 });
    expect(searchCoffeeShops).toHaveBeenCalledWith(
      "Mission",
      "San Francisco, CA",
    );
    // Clamped to 5, then capped at the number of candidates.
    expect(curateCrawl).toHaveBeenLastCalledWith(
      expect.anything(),
      "Mission",
      "San Francisco, CA",
      3,
    );

    await post({ neighborhood: "Mission", city: "Oakland", stopCount: 1 });
    expect(curateCrawl).toHaveBeenLastCalledWith(
      expect.anything(),
      "Mission",
      "Oakland",
      2,
    );
  });

  it("assembles an itinerary with walking legs attached to each stop after the first", async () => {
    searchCoffeeShops.mockResolvedValue([
      candidate("a", "A"),
      candidate("b", "B"),
    ]);
    curateCrawl.mockResolvedValue({
      title: "Mission crawl",
      intro: "Two stops.",
      stops: [curatedStop("a"), curatedStop("b", "")],
    });
    walkingRoute.mockResolvedValue({
      legs: [{ minutes: 6, meters: 480 }],
      totalMinutes: 6,
      totalMeters: 480,
      polyline: "abc",
    });

    const res = await post({ neighborhood: "Mission", stopCount: 2 });
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(walkingRoute).toHaveBeenCalledWith([
      { lat: 37.7, lng: -122.4 },
      { lat: 37.7, lng: -122.4 },
    ]);
    expect(body).toMatchObject({
      title: "Mission crawl",
      neighborhood: "Mission",
      totalWalkMinutes: 6,
      totalWalkMeters: 480,
      polyline: "abc",
    });
    expect(body.stops[0]).toMatchObject({
      placeId: "a",
      name: "A",
      blurb: "a blurb",
      nerdNotes: "Nerd notes.",
    });
    expect(body.stops[0].walkMinutesFromPrev).toBeUndefined();
    expect(body.stops[1]).toMatchObject({
      placeId: "b",
      walkMinutesFromPrev: 6,
      walkMetersFromPrev: 480,
    });
    // Empty nerd notes are dropped rather than rendered blank.
    expect(body.stops[1].nerdNotes).toBeUndefined();
  });

  it("drops stops whose placeId doesn't match a candidate", async () => {
    searchCoffeeShops.mockResolvedValue([
      candidate("a", "A"),
      candidate("b", "B"),
      candidate("c", "C"),
    ]);
    curateCrawl.mockResolvedValue({
      title: "t",
      intro: "i",
      stops: [curatedStop("a"), curatedStop("hallucinated"), curatedStop("c")],
    });
    walkingRoute.mockResolvedValue({
      legs: [{ minutes: 3, meters: 200 }],
      totalMinutes: 3,
      totalMeters: 200,
    });

    const res = await post({ neighborhood: "Mission" });
    const body = await res.json();
    expect(body.stops.map((s: { placeId: string }) => s.placeId)).toEqual([
      "a",
      "c",
    ]);
  });

  it("502s when fewer than two curated stops survive matching", async () => {
    searchCoffeeShops.mockResolvedValue([
      candidate("a", "A"),
      candidate("b", "B"),
    ]);
    curateCrawl.mockResolvedValue({
      title: "t",
      intro: "i",
      stops: [curatedStop("a"), curatedStop("ghost")],
    });

    const res = await post({ neighborhood: "Mission" });
    expect(res.status).toBe(502);
    await expect(res.json()).resolves.toEqual({
      error: "Could not assemble a crawl from the available cafes.",
    });
    expect(walkingRoute).not.toHaveBeenCalled();
  });

  it("503s when Claude is overloaded or rate limited", async () => {
    searchCoffeeShops.mockResolvedValue([
      candidate("a", "A"),
      candidate("b", "B"),
    ]);

    for (const status of [429, 503]) {
      curateCrawl.mockRejectedValueOnce(new MockAPIError(status));
      const res = await post({ neighborhood: "Mission" });
      expect(res.status).toBe(503);
      await expect(res.json()).resolves.toEqual({
        error: "Claude is busy right now. Wait a moment and try again.",
      });
    }
  });

  it("500s on an API error that isn't a capacity failure", async () => {
    searchCoffeeShops.mockResolvedValue([
      candidate("a", "A"),
      candidate("b", "B"),
    ]);
    curateCrawl.mockRejectedValue(new MockAPIError(undefined, "no status"));

    const res = await post({ neighborhood: "Mission" });
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "no status" });
  });

  it("500s with the error detail outside production", async () => {
    searchCoffeeShops.mockRejectedValue(new Error("Places text search failed"));

    const res = await post({ neighborhood: "Mission" });
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({
      error: "Places text search failed",
    });
  });

  it("hides upstream error detail in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    searchCoffeeShops.mockRejectedValue(
      new Error("Places text search failed (403): key=secret"),
    );

    const res = await post({ neighborhood: "Mission" });
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({
      error: "Could not plan a crawl right now. Please try again.",
    });
  });

  it("500s with a generic message when a non-Error is thrown", async () => {
    searchCoffeeShops.mockRejectedValue("boom");

    const res = await post({ neighborhood: "Mission" });
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({
      error: "Failed to plan the crawl.",
    });
  });
});
