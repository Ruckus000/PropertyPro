'use client';

import { useEffect, useRef } from 'react';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from '@propertypro/api-contract';
import { ApiRequestError, requestJson } from '@/lib/api/request-json';
import type { nextDeadlineResponseSchema } from '@/app/api/v1/compliance/next-deadline/contract';
import { COMPLIANCE_QUERY_KEY } from './use-compliance-checklist';

export type NextDeadlineData = z.infer<typeof nextDeadlineResponseSchema>;

const FIVE_MINUTES_MS = 5 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The one definition of the query, spread into every observer. A fetch takes its
 * options from whichever observer set them last, so an observer built apart from
 * this one would bring the client's default three retries with it. The key sits
 * under the compliance prefix so the Compliance and meeting mutations' prefix
 * invalidation refreshes it.
 */
const nextDeadlineQuery = (communityId: number) =>
  queryOptions({
    queryKey: [COMPLIANCE_QUERY_KEY, communityId, 'next-deadline'] as const,
    queryFn: () =>
      requestJson<NextDeadlineData>(`/api/v1/compliance/next-deadline?communityId=${communityId}`),
    staleTime: FIVE_MINUTES_MS,
    refetchOnWindowFocus: false,
    // One retry (about 2s to "Deadlines unavailable"; the default's three took about 9s),
    // and none for a 4xx: a refusal does not change on the second ask.
    retry: (failureCount, error) =>
      failureCount < 1 && !(error instanceof ApiRequestError && error.status >= 400 && error.status < 500),
  });

/**
 * The top bar's "Next deadline" (shell design 9.5). One request per community
 * however many pages are visited and however many instances (bar, drawer)
 * mount. No placeholder data: another community's item must never stand in
 * while this one loads. Mounting is the gate: a viewer who cannot see the chip
 * never mounts it, so makes no request. See `useNextDeadlineFreshness` for how
 * it stays current.
 */
export function useNextDeadline(communityId: number) {
  return useQuery({ ...nextDeadlineQuery(communityId), enabled: communityId > 0 });
}

/**
 * Keeps the chip's answer from going stale in a shell that never remounts.
 * The shell lives in the persistent layout, so the observer outlives every
 * navigation; with a five-minute `staleTime` and no polling, "Nothing due this
 * week" from Monday could still stand on Thursday. Three events re-ask. A
 * navigation and the tab becoming visible again do so only when the answer is
 * stale, which includes after a failure; a due item's time passing always does.
 * Call it once, from the shell, while the chip is mounted. It holds a disabled
 * observer to read the answer; the chip's own observer is what makes the query active.
 */
export function useNextDeadlineFreshness(communityId: number, pathname: string) {
  const queryClient = useQueryClient();
  const { data, dataUpdatedAt } = useQuery({ ...nextDeadlineQuery(communityId), enabled: false });

  const refetchIfStale = () =>
    queryClient.refetchQueries(
      {
        queryKey: nextDeadlineQuery(communityId).queryKey,
        type: 'active',
        // Read from dataUpdatedAt, not from the observer's cached `isStale`, which only
        // flips when its own timer fires.
        predicate: (query) => query.isStaleByTime(FIVE_MINUTES_MS),
      },
      { cancelRefetch: false },
    );

  // A navigation. The first render is not one.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    void refetchIfStale();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run on the path only
  }, [pathname]);

  // The tab coming back (this replaces focus refetch, which stays off).
  useEffect(() => {
    const onChange = () => {
      if (document.visibilityState === 'visible') void refetchIfStale();
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- depends on the community only
  }, [communityId]);

  // A due item's time passing turns it overdue: one timeout, capped at a day.
  const item = data?.item ?? null;
  const dueAt = item && item.state === 'due' ? item.dueAt : null;
  useEffect(() => {
    if (!dueAt) return;
    const wait = Date.parse(dueAt) - Date.now();
    if (!(wait > 0)) return; // already past: a re-ask now would loop on an answer that still says due
    const timer = setTimeout(() => {
      void queryClient.invalidateQueries({ queryKey: nextDeadlineQuery(communityId).queryKey });
    }, Math.min(wait, DAY_MS));
    return () => clearTimeout(timer);
  }, [dueAt, dataUpdatedAt, communityId, queryClient]);
}
