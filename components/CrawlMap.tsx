"use client";

import { useEffect, useState } from "react";
import {
  APIProvider,
  AdvancedMarker,
  Map,
  Marker,
  Pin,
  Polyline,
  useMap,
} from "@vis.gl/react-google-maps";
import type { ItineraryStop } from "@/lib/types";

const SF_CENTER = { lat: 37.7749, lng: -122.4194 };

function FitToStops({ stops }: { stops: ItineraryStop[] }) {
  const map = useMap();

  useEffect(() => {
    if (!map || stops.length === 0) return;
    const bounds = new google.maps.LatLngBounds();
    stops.forEach((s) => bounds.extend({ lat: s.lat, lng: s.lng }));
    map.fitBounds(bounds, 64);
  }, [map, stops]);

  return null;
}

interface CrawlMapProps {
  stops: ItineraryStop[];
  polyline?: string;
  activeStopId: string | null;
  onSelectStop: (placeId: string) => void;
}

export default function CrawlMap({
  stops,
  polyline,
  activeStopId,
  onSelectStop,
}: CrawlMapProps) {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY;
  // Advanced markers require a real Map ID from Google Cloud. Without one the
  // map reports an auth error and silently drops every marker, so fall back to
  // classic markers instead of passing a placeholder id.
  const mapId = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || undefined;
  const [loadError, setLoadError] = useState<string | null>(null);

  if (!apiKey) {
    return (
      <div className="flex h-full items-center justify-center rounded-2xl bg-stone-100 p-8 text-center text-sm text-stone-500 dark:bg-stone-900 dark:text-stone-400">
        Set NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY in .env.local to load the map.
      </div>
    );
  }

  // Without this the SDK only logs to the console and leaves a blank panel.
  if (loadError) {
    return (
      <div className="flex h-full items-center justify-center rounded-2xl bg-stone-100 p-8 text-center text-sm text-stone-500 dark:bg-stone-900 dark:text-stone-400">
        The map could not be loaded ({loadError}). Check
        NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY and its referrer restrictions.
      </div>
    );
  }

  return (
    <APIProvider
      apiKey={apiKey}
      onError={(error) => {
        console.error("Google Maps failed to load:", error);
        setLoadError(error instanceof Error ? error.message : String(error));
      }}
    >
      <Map
        mapId={mapId}
        defaultCenter={SF_CENTER}
        defaultZoom={13}
        gestureHandling="greedy"
        disableDefaultUI
        zoomControl
        className="h-full w-full rounded-2xl"
      >
        <FitToStops stops={stops} />

        {polyline && (
          <Polyline
            encodedPath={polyline}
            strokeColor="#b45309"
            strokeOpacity={0.9}
            strokeWeight={4}
          />
        )}

        {stops.map((stop, i) =>
          mapId ? (
            <AdvancedMarker
              key={stop.placeId}
              position={{ lat: stop.lat, lng: stop.lng }}
              title={stop.name}
              onClick={() => onSelectStop(stop.placeId)}
            >
              <Pin
                background={
                  activeStopId === stop.placeId ? "#78350f" : "#b45309"
                }
                borderColor="#451a03"
                glyphColor="#fffbeb"
                glyph={String(i + 1)}
                scale={activeStopId === stop.placeId ? 1.3 : 1.1}
              />
            </AdvancedMarker>
          ) : (
            <Marker
              key={stop.placeId}
              position={{ lat: stop.lat, lng: stop.lng }}
              title={stop.name}
              onClick={() => onSelectStop(stop.placeId)}
              label={{
                text: String(i + 1),
                color: "#fffbeb",
                fontWeight: "600",
              }}
            />
          ),
        )}
      </Map>
    </APIProvider>
  );
}
