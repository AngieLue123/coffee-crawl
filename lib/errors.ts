import Anthropic from "@anthropic-ai/sdk";

/** Overloaded or rate-limited — the same request may well succeed on a retry. */
export function isCapacityError(error: unknown): boolean {
  if (!(error instanceof Anthropic.APIError)) return false;
  const status = error.status ?? 0;
  return status === 429 || status >= 500;
}
