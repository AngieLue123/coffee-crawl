import Anthropic from "@anthropic-ai/sdk";

/** Timeout for a single call to Places or Routes. */
export const UPSTREAM_TIMEOUT_MS = 10_000;

/** Error bodies from Google can be long and carry raw request echoes. */
const MAX_DETAIL_LENGTH = 500;

export class UpstreamError extends Error {
  constructor(
    readonly service: string,
    readonly status: number,
    detail: string,
  ) {
    super(`${service} failed (${status}): ${detail.slice(0, MAX_DETAIL_LENGTH)}`);
    this.name = "UpstreamError";
  }
}

/**
 * Retryable capacity problems: quota, overload (Anthropic uses 529), and the
 * transient gateway statuses. A 501 or 505 is a permanent misuse and retrying
 * only doubles the latency of a request that will fail anyway.
 */
export function isCapacityStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 529;
}

export function isCapacityError(error: unknown): boolean {
  if (error instanceof UpstreamError) return isCapacityStatus(error.status);
  if (error instanceof Anthropic.APIError) return isCapacityStatus(error.status ?? 0);
  return false;
}
