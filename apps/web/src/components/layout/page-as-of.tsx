'use client';

/**
 * The running head's "As of" stamp: when this page's data was read.
 *
 * A page renders `<PageAsOf at={...} />` and the shell's breadcrumb strip shows
 * the stamp. The value and the setter live in two contexts so the page that
 * supplies a stamp never re-renders because of it; only the strip listens.
 *
 * Each `PageAsOf` claims the stamp with a private token and its cleanup
 * releases it only if it is still the owner, so a page that mounts while the
 * previous one is unmounting (a navigation) is not wiped by the old page's
 * cleanup.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

type Token = object;
interface Claims {
  claim: (token: Token, at: Date | null) => void;
  release: (token: Token) => void;
}

const ValueContext = createContext<Date | null>(null);
const ClaimsContext = createContext<Claims | null>(null);

export function PageAsOfProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState<Date | null>(null);
  const owner = useRef<Token | null>(null);

  const claim = useCallback((token: Token, at: Date | null) => {
    owner.current = token;
    setValue((prev) => (prev && at && prev.getTime() === at.getTime() ? prev : at));
  }, []);
  const release = useCallback((token: Token) => {
    if (owner.current !== token) return;
    owner.current = null;
    setValue(null);
  }, []);
  const claims = useMemo(() => ({ claim, release }), [claim, release]);

  return (
    <ClaimsContext.Provider value={claims}>
      <ValueContext.Provider value={value}>{children}</ValueContext.Provider>
    </ClaimsContext.Provider>
  );
}

/** Claim/release access, on its own context so its readers never see the value change. */
export function usePageAsOfClaims(): Claims | null {
  return useContext(ClaimsContext);
}

/** The stamp the current page supplied, or null. */
export function usePageAsOf(): Date | null {
  return useContext(ValueContext);
}

/**
 * When the rows on screen were read, for a query that may show placeholder rows
 * (keepPreviousData): a new key has data but `dataUpdatedAt` 0 until it lands,
 * so the last real time is kept. No data (a failed first load) gives undefined.
 *
 * `isError` is required: the pages swap their rows for an error section when
 * the query fails, even if react-query still holds the old `data`, and a stamp
 * over an error would claim a read nobody can see (spec section 10).
 *
 * Loading MORE rows must not move the stamp, because the top of the list was
 * not re-read. Two ways to say so, for the two shapes the app has:
 *  - `pageCount` (an infinite query's `pages.length`): a `dataUpdatedAt` change
 *    that arrives with more pages than before came from fetchNextPage and is
 *    ignored; a refetch re-reads from the top with the same count, so it moves.
 *  - `hold` (a cursor the page accumulates itself): while true, the stamp stays
 *    where it was, and the cursor query's time is skipped for good.
 */
export function useReadAt(query: {
  data: unknown;
  dataUpdatedAt: number;
  isError: boolean;
  pageCount?: number;
  hold?: boolean;
}): number | undefined {
  const { data, dataUpdatedAt, isError, pageCount = 0, hold = false } = query;
  const [seen, setSeen] = useState<{ updatedAt: number; pages: number; at: number | undefined }>({
    updatedAt: dataUpdatedAt,
    pages: pageCount,
    at: dataUpdatedAt > 0 ? dataUpdatedAt : undefined,
  });
  let at = seen.at;
  if (dataUpdatedAt !== seen.updatedAt || pageCount !== seen.pages) {
    const appended = seen.pages > 0 && pageCount > seen.pages;
    if (dataUpdatedAt > 0 && !appended && !hold) at = dataUpdatedAt;
    setSeen({ updatedAt: dataUpdatedAt, pages: pageCount, at });
  }
  if (isError || data === undefined) return undefined;
  return at;
}

function toMillis(at: Date | number | string | null | undefined): number | null {
  if (at === null || at === undefined) return null;
  const ms = at instanceof Date ? at.getTime() : typeof at === 'number' ? at : Date.parse(at);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

/** Stamps the strip with when this page's data was read. Renders nothing. */
export function PageAsOf({ at }: { at: Date | number | string | null | undefined }) {
  const claims = usePageAsOfClaims();
  const token = useRef<Token>({});
  const ms = toMillis(at);

  useEffect(() => {
    if (!claims) return;
    if (ms === null) claims.release(token.current);
    else claims.claim(token.current, new Date(ms));
  }, [claims, ms]);

  useEffect(() => {
    const mine = token.current;
    return () => claims?.release(mine);
  }, [claims]);

  return null;
}

function offsetOf(at: Date, timeZone: string): string | undefined {
  return new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName')?.value;
}

function dayKey(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' }).format(at);
}

const clean = (s: string) => s.replace(/[  ]/g, ' ');

/**
 * "As of Nov 30, 9:41 AM" in the community's zone. `short` drops the date when
 * the instant is today there. The zone's short name ("EST") is appended when
 * the viewer's UTC offset at that instant differs from the community's.
 * Pure: `now` and the viewer's zone are passed in.
 */
export function formatAsOf(
  at: Date,
  now: Date,
  communityTimeZone: string,
  viewerTimeZone: string,
): { full: string; short: string } {
  const withDate = clean(
    new Intl.DateTimeFormat('en-US', {
      timeZone: communityTimeZone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    }).format(at),
  );
  const timeOnly = clean(
    new Intl.DateTimeFormat('en-US', {
      timeZone: communityTimeZone, hour: 'numeric', minute: '2-digit',
    }).format(at),
  );
  const differs = offsetOf(at, communityTimeZone) !== offsetOf(at, viewerTimeZone);
  const zone = differs
    ? new Intl.DateTimeFormat('en-US', { timeZone: communityTimeZone, timeZoneName: 'short' })
        .formatToParts(at)
        .find((p) => p.type === 'timeZoneName')?.value
    : undefined;
  const suffix = zone ? ` ${zone}` : '';
  const today = dayKey(at, communityTimeZone) === dayKey(now, communityTimeZone);
  return {
    full: `As of ${withDate}${suffix}`,
    short: `As of ${today ? timeOnly : withDate}${suffix}`,
  };
}
