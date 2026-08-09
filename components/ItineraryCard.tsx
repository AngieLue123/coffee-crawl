"use client";

import type { ItineraryStop } from "@/lib/types";

const PRICE_LABELS: Record<string, string> = {
  PRICE_LEVEL_INEXPENSIVE: "$",
  PRICE_LEVEL_MODERATE: "$$",
  PRICE_LEVEL_EXPENSIVE: "$$$",
  PRICE_LEVEL_VERY_EXPENSIVE: "$$$$",
};

function metersToMiles(meters: number): string {
  return `${(meters / 1609.34).toFixed(1)} mi`;
}

// The cafes are in San Francisco, so "today" is today there, not wherever the
// browser happens to be.
const CITY_TIME_ZONE = "America/Los_Angeles";

function todayHours(hours?: string[]): string | undefined {
  if (!hours?.length) return undefined;
  // Each description is prefixed with its own day name, so matching on that is
  // safe regardless of which day the list starts on.
  const today = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    timeZone: CITY_TIME_ZONE,
  }).format(new Date());
  return hours.find((h) => h.startsWith(today));
}

interface ItineraryCardProps {
  stop: ItineraryStop;
  index: number;
  isActive: boolean;
  onSelect: () => void;
}

export default function ItineraryCard({
  stop,
  index,
  isActive,
  onSelect,
}: ItineraryCardProps) {
  const price = stop.priceLevel ? PRICE_LABELS[stop.priceLevel] : undefined;
  const hours = todayHours(stop.hours);

  return (
    <div>
      {stop.walkMinutesFromPrev !== undefined && (
        <div className="flex items-center gap-2 py-3 pl-4 text-xs text-stone-500 dark:text-stone-400">
          <span className="h-6 w-px bg-stone-300 dark:bg-stone-700" />
          <span>
            {stop.walkMinutesFromPrev} min walk
            {stop.walkMetersFromPrev
              ? ` · ${metersToMiles(stop.walkMetersFromPrev)}`
              : ""}
          </span>
        </div>
      )}

      {/* A button cannot contain the Maps link, so the card is a container with
          its own keyboard affordance instead. */}
      <div
        role="button"
        tabIndex={0}
        onClick={onSelect}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect();
          }
        }}
        aria-current={isActive ? "step" : undefined}
        className={`w-full cursor-pointer rounded-2xl border p-5 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-700 ${
          isActive
            ? "border-amber-700 bg-amber-50 shadow-sm dark:border-amber-600 dark:bg-amber-950/40"
            : "border-stone-200 bg-white hover:border-stone-300 dark:border-stone-800 dark:bg-stone-900 dark:hover:border-stone-700"
        }`}
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-700 text-sm font-semibold text-amber-50">
            {index + 1}
          </span>

          <div className="min-w-0 flex-1">
            <h3 className="font-semibold text-stone-900 dark:text-stone-100">
              {stop.name}
            </h3>

            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500 dark:text-stone-400">
              {stop.rating !== undefined && (
                <span>
                  ★ {stop.rating.toFixed(1)}
                  {stop.ratingCount ? ` (${stop.ratingCount})` : ""}
                </span>
              )}
              {price && <span>{price}</span>}
              {hours && <span>{hours}</span>}
            </div>

            <p className="mt-3 text-sm leading-relaxed text-stone-700 dark:text-stone-300">
              {stop.blurb}
            </p>

            <p className="mt-3 text-sm font-medium text-amber-800 dark:text-amber-500">
              Order: {stop.orderSuggestion}
            </p>

            {stop.nerdNotes && (
              <p className="mt-2 border-l-2 border-stone-200 pl-3 text-xs italic leading-relaxed text-stone-500 dark:border-stone-700 dark:text-stone-400">
                {stop.nerdNotes}
              </p>
            )}

            <div className="mt-3 flex items-center gap-3 text-xs">
              <span className="text-stone-500 dark:text-stone-400">
                {stop.address}
              </span>
              {stop.googleMapsUri && (
                <a
                  href={stop.googleMapsUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  aria-label={`Open ${stop.name} in Google Maps`}
                  className="shrink-0 text-amber-800 underline underline-offset-2 dark:text-amber-500"
                >
                  Maps
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
