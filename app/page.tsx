"use client";

import { useState } from "react";
import CrawlMap from "@/components/CrawlMap";
import ItineraryCard from "@/components/ItineraryCard";
import type { CrawlItinerary, ItineraryStop } from "@/lib/types";

// Stable identity so the map's fit-to-bounds effect doesn't re-run per render.
const NO_STOPS: ItineraryStop[] = [];

const SUGGESTIONS = [
  "Russian Hill",
  "Mission Bay",
  "Hayes Valley",
  "North Beach",
  "the Mission",
];

export default function Home() {
  const [neighborhood, setNeighborhood] = useState("");
  const [stopCount, setStopCount] = useState(3);
  const [itinerary, setItinerary] = useState<CrawlItinerary | null>(null);
  const [activeStopId, setActiveStopId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function planCrawl(area: string) {
    if (!area.trim() || loading) return;

    setLoading(true);
    setError(null);
    setItinerary(null);
    setActiveStopId(null);

    try {
      const res = await fetch("/api/crawl", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ neighborhood: area, stopCount }),
      });

      // A gateway timeout or proxy error page isn't JSON, so don't assume it.
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error ?? `Request failed (${res.status}).`);
      }
      if (!data) throw new Error("Received an unreadable response.");

      setItinerary(data as CrawlItinerary);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    // w-full is required: <body> is a flex column, and a flex item with auto
    // side margins shrinks to fit its content instead of filling the row.
    <main className="mx-auto w-full min-h-screen max-w-7xl px-6 py-10">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight text-stone-900 dark:text-stone-100">
          Coffee Crawl Planner
        </h1>
        <p className="mt-2 text-stone-600 dark:text-stone-400">
          Tell us where you&rsquo;re starting in San Francisco and we&rsquo;ll
          build a walkable specialty coffee route.
        </p>
      </header>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          planCrawl(neighborhood);
        }}
        className="mb-4 flex flex-wrap items-center gap-3"
      >
        <input
          value={neighborhood}
          onChange={(e) => setNeighborhood(e.target.value)}
          placeholder="Starting area, e.g. Russian Hill"
          maxLength={100}
          aria-label="Starting neighborhood"
          className="min-w-64 flex-1 rounded-xl border border-stone-300 bg-white px-4 py-3 text-stone-900 outline-none placeholder:text-stone-400 focus:border-amber-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
        />

        <label className="flex items-center gap-2 text-sm text-stone-600 dark:text-stone-400">
          Stops
          <select
            value={stopCount}
            onChange={(e) => setStopCount(Number(e.target.value))}
            className="rounded-xl border border-stone-300 bg-white px-3 py-3 text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
          >
            {[2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>

        <button
          type="submit"
          disabled={loading || !neighborhood.trim()}
          className="rounded-xl bg-amber-700 px-6 py-3 font-medium text-amber-50 transition hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "Brewing…" : "Plan my crawl"}
        </button>
      </form>

      <div className="mb-8 flex flex-wrap gap-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => {
              setNeighborhood(s);
              planCrawl(s);
            }}
            disabled={loading}
            className="rounded-full border border-stone-300 px-3 py-1 text-sm text-stone-600 transition hover:border-amber-700 hover:text-amber-800 disabled:opacity-50 dark:border-stone-700 dark:text-stone-400"
          >
            {s}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
        <section className="order-2 lg:order-1">
          {loading && (
            <p className="text-sm text-stone-500 dark:text-stone-400">
              Finding roasters and routing the walk&hellip;
            </p>
          )}

          {itinerary && (
            <>
              <div className="mb-5">
                <h2 className="text-xl font-semibold text-stone-900 dark:text-stone-100">
                  {itinerary.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-stone-600 dark:text-stone-400">
                  {itinerary.intro}
                </p>
                <p className="mt-2 text-xs text-stone-500 dark:text-stone-500">
                  {itinerary.stops.length} stops
                  {itinerary.totalWalkMinutes > 0 &&
                    ` · ${itinerary.totalWalkMinutes} min total walking`}
                </p>
              </div>

              {itinerary.stops.map((stop, i) => (
                <ItineraryCard
                  key={stop.placeId}
                  stop={stop}
                  index={i}
                  isActive={activeStopId === stop.placeId}
                  onSelect={() => setActiveStopId(stop.placeId)}
                />
              ))}
            </>
          )}
        </section>

        <section className="order-1 h-[420px] lg:sticky lg:top-6 lg:order-2 lg:h-[calc(100vh-6rem)]">
          <CrawlMap
            stops={itinerary?.stops ?? NO_STOPS}
            polyline={itinerary?.polyline}
            activeStopId={activeStopId}
            onSelectStop={setActiveStopId}
          />
        </section>
      </div>
    </main>
  );
}
