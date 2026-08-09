import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CoffeeCandidate } from "@/lib/types";

const create = vi.fn();

class MockAPIError extends Error {
  status: number | undefined;
  constructor(status: number | undefined, message = "api error") {
    super(message);
    this.status = status;
  }
}

vi.mock("@anthropic-ai/sdk", () => {
  class MockAnthropic {
    beta = { messages: { create } };
    static APIError = MockAPIError;
  }
  return { default: MockAnthropic, APIError: MockAPIError };
});

const { curateCrawl } = await import("@/lib/curate");

const candidates: CoffeeCandidate[] = [
  {
    placeId: "place-1",
    name: "Sightglass",
    address: "270 7th St",
    lat: 37.7,
    lng: -122.4,
    rating: 4.4,
    ratingCount: 2100,
    priceLevel: "PRICE_LEVEL_MODERATE",
    openNow: true,
    hours: ["Monday: 7 AM – 5 PM"],
    editorialSummary: "Airy roastery cafe.",
    reviewSnippets: ["Great single-origin pour-over."],
    googleMapsUri: "https://maps.google.com/?cid=1",
  },
  {
    placeId: "place-2",
    name: "Ritual",
    address: "1026 Valencia St",
    lat: 37.75,
    lng: -122.42,
    reviewSnippets: [],
  },
];

const curated = {
  title: "A Mission crawl",
  intro: "Three stops.",
  stops: [
    {
      placeId: "place-1",
      blurb: "Roastery in a sunlit warehouse.",
      orderSuggestion: "Single-origin pour-over",
      nerdNotes: "Rotating Ethiopian.",
    },
  ],
};

const textResponse = (payload: unknown) => ({
  stop_reason: "end_turn",
  content: [
    { type: "thinking", thinking: "..." },
    { type: "text", text: JSON.stringify(payload) },
  ],
});

describe("curateCrawl", () => {
  beforeEach(() => {
    create.mockReset();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sends a trimmed candidate catalog to the primary model and parses the JSON reply", async () => {
    create.mockResolvedValue(textResponse(curated));

    await expect(
      curateCrawl(candidates, "Mission", "San Francisco, CA", 3),
    ).resolves.toEqual(curated);

    expect(create).toHaveBeenCalledTimes(1);
    const request = create.mock.calls[0][0];
    expect(request.model).toBe("claude-opus-5");
    expect(request.fallbacks).toBe("default");
    expect(request.output_config.format.type).toBe("json_schema");

    const prompt = request.messages[0].content as string;
    expect(prompt).toContain("Plan a 3-stop coffee crawl starting in Mission");
    const catalog = JSON.parse(prompt.slice(prompt.indexOf("[")));
    expect(catalog).toEqual([
      {
        placeId: "place-1",
        name: "Sightglass",
        address: "270 7th St",
        rating: 4.4,
        ratingCount: 2100,
        priceLevel: "PRICE_LEVEL_MODERATE",
        summary: "Airy roastery cafe.",
        reviews: ["Great single-origin pour-over."],
      },
      {
        placeId: "place-2",
        name: "Ritual",
        address: "1026 Valencia St",
        reviews: [],
      },
    ]);
    // Coordinates and hours aren't useful to the model and stay out of the prompt.
    expect(prompt).not.toContain("lat");
  });

  it("retries on the fallback model when the primary is overloaded", async () => {
    create
      .mockRejectedValueOnce(new MockAPIError(529, "overloaded"))
      .mockResolvedValueOnce(textResponse(curated));

    await expect(
      curateCrawl(candidates, "Mission", "SF", 2),
    ).resolves.toEqual(curated);

    expect(create.mock.calls[0][0].model).toBe("claude-opus-5");
    const fallbackRequest = create.mock.calls[1][0];
    expect(fallbackRequest.model).toBe("claude-sonnet-5");
    // Server-side refusal fallback is Opus-only and must not ride along.
    expect(fallbackRequest.fallbacks).toBeUndefined();
    expect(fallbackRequest.betas).toBeUndefined();
  });

  it("retries on the fallback model when the primary is rate limited", async () => {
    create
      .mockRejectedValueOnce(new MockAPIError(429, "rate limited"))
      .mockResolvedValueOnce(textResponse(curated));

    await curateCrawl(candidates, "Mission", "SF", 2);

    expect(create).toHaveBeenCalledTimes(2);
  });

  it("rethrows non-capacity API errors without retrying", async () => {
    create.mockRejectedValueOnce(new MockAPIError(400, "bad request"));

    await expect(curateCrawl(candidates, "Mission", "SF", 2)).rejects.toThrow(
      "bad request",
    );
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("treats an API error without a status as non-capacity", async () => {
    create.mockRejectedValueOnce(new MockAPIError(undefined, "no status"));

    await expect(curateCrawl(candidates, "Mission", "SF", 2)).rejects.toThrow(
      "no status",
    );
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("rethrows errors that aren't API errors", async () => {
    create.mockRejectedValueOnce(new Error("socket hang up"));

    await expect(curateCrawl(candidates, "Mission", "SF", 2)).rejects.toThrow(
      "socket hang up",
    );
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("throws when the model refuses", async () => {
    create.mockResolvedValue({ stop_reason: "refusal", content: [] });

    await expect(curateCrawl(candidates, "Mission", "SF", 2)).rejects.toThrow(
      "The itinerary request was declined by the model.",
    );
  });

  it("throws when the response carries no text block", async () => {
    create.mockResolvedValue({
      stop_reason: "end_turn",
      content: [{ type: "thinking", thinking: "..." }],
    });

    await expect(curateCrawl(candidates, "Mission", "SF", 2)).rejects.toThrow(
      "No itinerary text returned.",
    );
  });
});
