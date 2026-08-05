import Anthropic from "@anthropic-ai/sdk";
import type { CoffeeCandidate } from "./types";

const anthropic = new Anthropic();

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

  const response = await anthropic.beta.messages.create({
    model: "claude-opus-5",
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: {
      effort: "low",
      format: { type: "json_schema", schema: CRAWL_SCHEMA },
    },
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: `Plan a ${stopCount}-stop coffee crawl starting in ${neighborhood}, ${city}.

Choose exactly ${stopCount} stops from these candidates and return them in walking order. Use each candidate's placeId verbatim.

${JSON.stringify(catalog, null, 2)}`,
      },
    ],
  });

  if (response.stop_reason === "refusal") {
    throw new Error("The itinerary request was declined by the model.");
  }

  const text = response.content.find((b) => b.type === "text");
  if (!text || text.type !== "text") {
    throw new Error("No itinerary text returned.");
  }

  return JSON.parse(text.text) as CuratedCrawl;
}
