/**
 * Shared POST helper for the Google Maps Platform v1 APIs (Places, Routes).
 * They share the same auth header, field-mask convention, and error shape.
 */
export async function googleMapsPost<T>(
  url: string,
  fieldMask: string,
  body: unknown,
  label: string,
): Promise<T> {
  const apiKey = process.env.GOOGLE_MAPS_SERVER_KEY;
  if (!apiKey) throw new Error("GOOGLE_MAPS_SERVER_KEY is not set");

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": fieldMask,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`${label} failed (${res.status}): ${detail}`);
  }

  return (await res.json()) as T;
}
