/**
 * Request validation for the crawl route. The values here are interpolated into
 * upstream search queries and into a model prompt, so they are length-capped
 * and stripped of control characters before they leave the process.
 */

export const MAX_PLACE_NAME_LENGTH = 80;

const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g;

export function cleanPlaceName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.replace(CONTROL_CHARS, " ").replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned.length > MAX_PLACE_NAME_LENGTH) return undefined;
  return cleaned;
}

export function clampStopCount(value: unknown, fallback = 3): number | undefined {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value)) return undefined;
  return Math.min(Math.max(value, 2), 5);
}
