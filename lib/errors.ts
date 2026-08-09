export function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Failure from a third-party HTTP service. Carries the service name and HTTP
 * status so the API route can map it to a response instead of collapsing every
 * upstream problem into an opaque 500.
 */
export class UpstreamServiceError extends Error {
  readonly service: string;
  readonly status?: number;

  constructor(
    service: string,
    message: string,
    options?: { status?: number; cause?: unknown },
  ) {
    super(message, { cause: options?.cause });
    this.name = "UpstreamServiceError";
    this.service = service;
    this.status = options?.status;
  }
}
