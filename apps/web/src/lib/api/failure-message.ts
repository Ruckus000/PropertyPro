import { ApiRequestError } from '@/lib/api/request-json';

/**
 * What to tell someone when a request failed: the server's own words when the
 * server answered, and `fallback` when it did not. A request that never got an
 * answer throws the browser's text ("Failed to fetch", Safari's "Load failed"),
 * which says nothing a person can act on.
 */
export function failureMessage(error: unknown, fallback: string): string {
  return error instanceof ApiRequestError && error.message ? error.message : fallback;
}
