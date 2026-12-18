import type { ApiErrorBody } from "@ventra/shared";

/** Thrown by routes/services; the error handler turns it into {"error": {code, message, details}}. */
export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
    public readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }

  body(): ApiErrorBody {
    return { error: { code: this.code, message: this.message, details: this.details } };
  }
}
