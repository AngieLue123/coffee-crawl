# Coffee Crawl Planner

Enter a starting neighborhood in San Francisco and get a walkable specialty
coffee crawl: an ordered set of stops on a map, with walking times between them
and a drink suggestion at each.

## How it works

A single API route (`app/api/crawl/route.ts`) orchestrates three services, all
server-side so no API key reaches the browser except the referrer-restricted
Maps browser key:

1. **Google Places (New) text search** (`lib/places.ts`) finds candidate cafes
   near the neighborhood and pulls ratings, hours, price level, and review
   excerpts. The review text is what makes the "coffee nerd" signal possible —
   mentions of single-origin, pour-over, or specific roasters come from here.
2. **Claude** (`lib/curate.ts`) picks and orders the stops and writes the copy.
   It runs `claude-opus-5` with adaptive thinking and a JSON schema via
   `output_config.format`, so the response is guaranteed-parseable and each stop
   carries back the `placeId` it was chosen from. When Opus is overloaded or
   rate-limited the same request is retried on `claude-sonnet-5`; set
   `CRAWL_MODEL` / `CRAWL_FALLBACK_MODEL` to override either.
3. **Google Routes API** (`lib/routes.ts`) computes the walking route through
   the chosen stops in order, returning per-leg times plus an encoded polyline
   that the map draws directly.

Stops whose `placeId` doesn't match a real candidate are dropped rather than
rendered, so a hallucinated stop can never reach the map; repeats and any stops
beyond the requested count are dropped for the same reason.

Only Places is load-bearing. If Routes fails, the crawl is still served without
walking times or a polyline rather than failing the request.

## Setup

Requires **Node.js 20.9+** (Next.js 16). If you're on an older Node, this
project will not start — `nvm use 22` or similar.

```bash
cp .env.example .env.local   # then fill in the four values
npm install
npm run dev
```

### Keys you need

| Variable | Where it's used | Notes |
| --- | --- | --- |
| `GOOGLE_MAPS_SERVER_KEY` | Places + Routes, server only | Enable **Places API (New)** and **Routes API** in Google Cloud. Never expose this. |
| `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` | Maps JS SDK in the browser | Restrict by HTTP referrer. |
| `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID` | Marker style | Optional. A real Map ID enables Advanced Markers (styled numbered pins); blank falls back to classic markers. A placeholder value breaks the map — see below. |
| `ANTHROPIC_API_KEY` | Claude curation | Read automatically by the SDK. |

### Map IDs and markers

Google's Advanced Markers require a **real** Map ID issued by your Cloud project
(Maps → Map Management → Create Map ID, vector). Passing a made-up value such as
`DEMO_MAP_ID` makes the Maps SDK log *"The map is initialized without a valid
Map ID"*, silently render zero markers, and overlay a "This page can't load
Google Maps correctly" watermark.

So `CrawlMap` treats the Map ID as opt-in: set it and you get styled numbered
pins via `AdvancedMarker`; leave it blank and the map falls back to classic
`Marker` pins, which need no Map ID. Both paths draw the route polyline.

## Performance

A full crawl request takes **16–20 seconds** against a production build: Places
search, Claude curation, then the walking route, in sequence. Curation is the
bulk of it and runs at `effort: "low"` in `lib/curate.ts` — raising it to
`medium` roughly triples latency for no visible quality gain on this task.

`maxDuration` on the route is 300s, which is the default and the ceiling on
every Vercel plan, so there is generous headroom over the ~20s typical case.
The Google calls each abort after 10s and the Anthropic client is capped at 60s
per attempt, so a hung upstream can't hold the function for the full 300s — but
note that a sustained Opus overload still means five retries plus a Sonnet
fallback before the user sees the 503.

Note that `next dev` can be much slower and can even fail a request outright
while Turbopack is recompiling a route you just edited — the compile starves the
event loop mid-request. Measure against `npm run build && npm start`, not `next
dev`.

## Deploying to Vercel

Add all four environment variables in the project settings. The two
`NEXT_PUBLIC_` values are inlined at build time, so they must be present before
the build runs, and changing them later requires a redeploy.

## Note on the build command

`npm run build` uses `next build --webpack`. Turbopack is the Next 16 default
and works for `next dev`, but its production PostCSS worker fails to load
Tailwind's native `oxide` binary on this machine. Dev stays on Turbopack; only
the production build opts out. Retry plain `next build` after a Next or Tailwind
upgrade and drop the flag if it passes.
