import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { walkingRoute } from "@/lib/routes";

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200 });

const stops = [
  { lat: 37.76, lng: -122.42 },
  { lat: 37.77, lng: -122.43 },
  { lat: 37.78, lng: -122.44 },
];

describe("walkingRoute", () => {
  beforeEach(() => {
    process.env.GOOGLE_MAPS_SERVER_KEY = "test-key";
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("returns an empty route without calling the API for fewer than two stops", async () => {
    await expect(walkingRoute([])).resolves.toEqual({
      legs: [],
      totalMinutes: 0,
      totalMeters: 0,
    });
    await expect(walkingRoute([stops[0]])).resolves.toEqual({
      legs: [],
      totalMinutes: 0,
      totalMeters: 0,
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("throws when the server key is missing", async () => {
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
    await expect(walkingRoute(stops)).rejects.toThrow(
      "GOOGLE_MAPS_SERVER_KEY is not set",
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sends the first and last stop as origin/destination and the rest as intermediates", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse({ routes: [] }));

    await walkingRoute(stops);

    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe(
      "https://routes.googleapis.com/directions/v2:computeRoutes",
    );
    expect(
      (init as RequestInit & { headers: Record<string, string> }).headers[
        "X-Goog-Api-Key"
      ],
    ).toBe("test-key");

    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.origin.location.latLng).toEqual({
      latitude: 37.76,
      longitude: -122.42,
    });
    expect(body.destination.location.latLng).toEqual({
      latitude: 37.78,
      longitude: -122.44,
    });
    expect(body.intermediates).toEqual([
      { location: { latLng: { latitude: 37.77, longitude: -122.43 } } },
    ]);
    expect(body.travelMode).toBe("WALK");
  });

  it("throws with the status and body when the API fails", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response("quota exceeded", { status: 429 }),
    );

    await expect(walkingRoute(stops)).rejects.toThrow(
      "Routes computeRoutes failed (429): quota exceeded",
    );
  });

  it("returns an empty route when the response carries no routes", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse({}));

    await expect(walkingRoute(stops)).resolves.toEqual({
      legs: [],
      totalMinutes: 0,
      totalMeters: 0,
    });
  });

  it("converts leg durations to rounded minutes and passes through the polyline", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({
        routes: [
          {
            duration: "700s",
            distanceMeters: 950,
            polyline: { encodedPolyline: "abc123" },
            legs: [
              { duration: "372s", distanceMeters: 500 },
              { duration: "328s", distanceMeters: 450 },
            ],
          },
        ],
      }),
    );

    await expect(walkingRoute(stops)).resolves.toEqual({
      legs: [
        { minutes: 6, meters: 500 },
        { minutes: 5, meters: 450 },
      ],
      totalMinutes: 12,
      totalMeters: 950,
      polyline: "abc123",
    });
  });

  it("defaults missing durations and distances to zero", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ routes: [{ legs: [{}] }] }),
    );

    await expect(walkingRoute(stops)).resolves.toEqual({
      legs: [{ minutes: 0, meters: 0 }],
      totalMinutes: 0,
      totalMeters: 0,
      polyline: undefined,
    });
  });

  it("treats an unparseable duration and an absent legs array as zero", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ routes: [{ duration: "not-a-duration" }] }),
    );

    await expect(walkingRoute(stops)).resolves.toEqual({
      legs: [],
      totalMinutes: 0,
      totalMeters: 0,
      polyline: undefined,
    });
  });
});
