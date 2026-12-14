import { ApiRequestError, NO_SERVER_MESSAGE } from '@/lib/api/request-json';

/**
 * What to tell someone when a request failed: the server's own words when the
 * server wrote some for a person, and `fallback` otherwise. Three cases have no
 * such words: a request that never got an answer (the browser's "Failed to
 * fetch", Safari's "Load failed"), the error handler's catch-all
 * (`INTERNAL_ERROR`, "An unexpected error occurred"), and an answer with no
 * message at all (`NO_SERVER_MESSAGE`). A deliberate message on a 5xx, such as
 * "The code could not be emailed", is still shown.
 */
export function failureMessage(error: unknown, fallback: string): string {
  if (!(error instanceof ApiRequestError) || !error.message) return fallback;
  if (error.code === 'INTERNAL_ERROR' || error.message === NO_SERVER_MESSAGE) return fallback;
  return error.message;
}
