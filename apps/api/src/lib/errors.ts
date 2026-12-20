import type { ApiErrorBody } from "@ventra/shared";
import { errorEn } from "./errors-en.js";
import { curLang } from "./i18n.js";

/** Thrown by routes/services; the error handler turns it into {"error": {code, message, details}}. */
export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
    public readonly details: Record<string, unknown> = {},
  ) {
    // written in Indonesian; a request in English gets the English text (lib/errors-en.ts)
    super(curLang() === "en" ? errorEn(message) : message);
  }

  body(): ApiErrorBody {
    return { error: { code: this.code, message: this.message, details: this.details } };
  }
}
