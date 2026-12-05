/** What a Jev station asks of the TypeSafe API. The key is passed with each call: it lives with the connectors. */
export interface JevRequest {
  model: string;
  state: string;
  questions: Record<string, { type: string; instructions: string; criteria?: unknown }>;
}
export interface JevResponse {
  /** The versioned model that answered (`jev-1.14.0`), whatever alias was asked. */
  model: string;
  answers: Record<string, unknown>;
  inputTokens: number;
}
/** The API refused or could not be reached. `status` 0: no answer at all. `retryAfterMs`: what a 429 said to wait. */
export class JevApiError extends Error {
  constructor(message: string, readonly status: number, readonly retryAfterMs: number | null = null) { super(message); this.name = 'JevApiError'; }
}
export interface JevPort {
  decide(key: string, request: JevRequest, options?: { long?: boolean }): Promise<JevResponse>;
  /** The model names the key may ask: also how a key is checked, at no cost. */
  models(key: string): Promise<string[]>;
}
/** The key, read where the connectors keep it; null when there is none. */
export type JevKey = () => Promise<string | null>;
