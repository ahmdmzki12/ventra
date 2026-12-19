/** Sanitized provider failure (never contains keys or raw upstream bodies). */
export class ProviderError extends Error {}

/** A page could not be read (blocked, login wall, not public, ...). */
export class FetchError extends Error {}

export class Cancelled extends Error {}

export class BudgetExceeded extends Error {}

/** The mission needs something from the user (e.g. capital); it waits in waiting_for_input. */
export interface InputField {
  name: string;
  label: string;
  /** pre-filled value the user can confirm (e.g. the product name read from the link) */
  value?: string | null;
}

export class NeedInput extends Error {
  readonly question: { message: string; fields: InputField[] };
  constructor(message: string, fields: InputField[]) {
    super(message);
    this.question = { message, fields };
  }
}
