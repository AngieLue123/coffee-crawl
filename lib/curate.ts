import Anthropic from "@anthropic-ai/sdk";
import { describe } from "./errors";
import type { CoffeeCandidate } from "./types";

// Overload (529) and rate-limit (429) responses are common enough on a
// user-facing request that the SDK's default of 2 retries isn't enough.
const anthropic = new Anthropic({ maxRetries: 5 });

export interface CuratedStop {
  placeId: string;
  blurb: string;
  orderSuggestion: string;
  nerdNotes?: string;
}

export interface CuratedCrawl {
  title: string;
  intro: string;
  stops: CuratedStop[];
}

const CRAWL_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    intro: { type: "string" },
    stops: {
      type: "array",
      items: {
        type: "object",
        properties: {
          placeId: { type: "string" },
          blurb: { type: "string" },
          orderSuggestion: { type: "string" },
          nerdNotes: { type: "string" },
        },
        required: ["placeId", "blurb", "orderSuggestion", "nerdNotes"],
        additionalProperties: false,
      },
    },
  },
  required: ["title", "intro", "stops"],
  additionalProperties: false,
} as const;

const SYSTEM = `You plan walkable specialty-coffee crawls. You are given candidate cafes near a starting neighborhood with ratings, hours, and real review excerpts.

Pick the stops that make the best crawl and order them so the drinks build sensibly: a proper espresso or filter early while the palate is fresh, something lighter or sweeter later. Favor distinctive independent roasters over chains, and weigh review substance over raw star count — a 4.4 with reviewers describing single-origin pour-overs beats a 4.8 that reads like a laptop lounge.

Every claim must come from the candidate data you were given. Do not invent drinks, roasters, awards, or origins. If the reviews say nothing distinctive about a place, keep its notes plain rather than embellishing.

Write with specifics, not adjectives. Each blurb is one or two sentences on what makes the stop worth the walk. orderSuggestion names one drink and stays under about ten words. nerdNotes is for details a coffee obsessive would want — roast profile, brew methods, single-origin or rotating offerings — drawn only from the reviews; use an empty string when the data doesn't support one.`;

const PRIMARY_MODEL = "claude-opus-5";
const FALLBACK_MODEL = "claude-sonnet-5";

/** Overloaded or rate-limited — the same request may well succeed elsewhere. */
function isCapacityError(error: unknown): boolean {
  if (!(error instanceof Anthropic.APIError)) return false;
  const status = error.status ?? 0;
  return status === 429 || status >= 500;
}

export async function curateCrawl(
  candidates: CoffeeCandidate[],
  neighborhood: string,
  city: string,
  stopCount: number,
): Promise<CuratedCrawl> {
  const catalog = candidates.map((c) => ({
    placeId: c.placeId,
    name: c.name,
    address: c.address,
    rating: c.rating,
    ratingCount: c.ratingCount,
    priceLevel: c.priceLevel,
    summary: c.editorialSummary,
    reviews: c.reviewSnippets,
  }));

  const request = {
    max_tokens: 8000,
    thinking: { type: "adaptive" as const },
    output_config: {
      effort: "low" as const,
      format: { type: "json_schema" as const, schema: CRAWL_SCHEMA },
    },
    system: SYSTEM,
    messages: [
      {
        role: "user" as const,
        content: `Plan a ${stopCount}-stop coffee crawl starting in ${neighborhood}, ${city}.

Choose exactly ${stopCount} stops from these candidates and return them in walking order. Use each candidate's placeId verbatim.

${JSON.stringify(catalog, null, 2)}`,
      },
    ],
  };

  // `fallbacks` covers policy refusals, not capacity. Opus can be overloaded
  // outright, so fall back to Sonnet rather than failing the request.
  let response;
  try {
    // Server-side refusal fallback is Opus-only, so it rides on the primary
    // request only — sending it to Sonnet is rejected outright.
    response = await anthropic.beta.messages.create({
      ...request,
      model: PRIMARY_MODEL,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
  } catch (error) {
    if (!isCapacityError(error)) throw error;
    console.warn(
      `${PRIMARY_MODEL} unavailable; retrying on ${FALLBACK_MODEL}`,
      error,
    );
    response = await anthropic.beta.messages.create({
      ...request,
      model: FALLBACK_MODEL,
    });
  }

  if (response.stop_reason === "refusal") {
    throw new Error("The itinerary request was declined by the model.");
  }

  // A truncated response is still valid JSON-schema output up to the cut, so
  // it fails later as a parse error unless it is named here.
  if (response.stop_reason === "max_tokens") {
    throw new Error(
      "The itinerary was cut off before it finished; try fewer stops.",
    );
  }

  const text = response.content.find((b) => b.type === "text");
  if (!text || text.type !== "text") {
    throw new Error(
      `No itinerary text returned (stop_reason: ${response.stop_reason ?? "none"}).`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text.text);
  } catch (error) {
    throw new Error(`Itinerary JSON could not be parsed: ${describe(error)}`, {
      cause: error,
    });
  }

  return assertCuratedCrawl(parsed);
}

function isCuratedStop(value: unknown): value is CuratedStop {
  if (typeof value !== "object" || value === null) return false;
  const stop = value as Record<string, unknown>;
  return (
    typeof stop.placeId === "string" &&
    typeof stop.blurb === "string" &&
    typeof stop.orderSuggestion === "string" &&
    (stop.nerdNotes === undefined || typeof stop.nerdNotes === "string")
  );
}

/**
 * The schema is enforced server-side, but the parsed value is still `any` at
 * runtime; check it here so a malformed crawl fails with a clear message
 * instead of surfacing as undefined fields in the UI.
 */
function assertCuratedCrawl(value: unknown): CuratedCrawl {
  if (typeof value !== "object" || value === null) {
    throw new Error("Itinerary JSON was not an object.");
  }

  const crawl = value as Record<string, unknown>;
  if (typeof crawl.title !== "string" || typeof crawl.intro !== "string") {
    throw new Error("Itinerary JSON is missing its title or intro.");
  }
  if (!Array.isArray(crawl.stops) || !crawl.stops.every(isCuratedStop)) {
    throw new Error("Itinerary JSON contains malformed stops.");
  }

  return {
    title: crawl.title,
    intro: crawl.intro,
    stops: crawl.stops,
  };
}
