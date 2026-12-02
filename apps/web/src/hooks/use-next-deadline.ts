'use client';

import { useQuery } from '@tanstack/react-query';
import type { z } from '@propertypro/api-contract';
import { requestJson } from '@/lib/api/request-json';
import type { nextDeadlineResponseSchema } from '@/app/api/v1/compliance/next-deadline/contract';
import { COMPLIANCE_QUERY_KEY } from './use-compliance-checklist';

export type NextDeadlineData = z.infer<typeof nextDeadlineResponseSchema>;

const FIVE_MINUTES_MS = 5 * 60 * 1000;

/**
 * The top bar's "Next deadline" (shell design 9.5). The key sits under the
 * compliance prefix so the Compliance and meeting mutations' prefix
 * invalidation refreshes it. One request per community however many pages are
 * visited and however many instances (bar, drawer) mount. No placeholder data:
 * another community's item must never stand in while this one loads.
 * `enabled` is the caller's gate; a viewer who cannot see the chip makes no request.
 */
export function useNextDeadline(communityId: number, options: { enabled: boolean }) {
  return useQuery({
    queryKey: [COMPLIANCE_QUERY_KEY, communityId, 'next-deadline'],
    queryFn: () =>
      requestJson<NextDeadlineData>(`/api/v1/compliance/next-deadline?communityId=${communityId}`),
    enabled: options.enabled && communityId > 0,
    staleTime: FIVE_MINUTES_MS,
    refetchOnWindowFocus: false,
    // One retry (about 2s to "Deadlines unavailable"); the default's three took about 9s.
    retry: 1,
  });
}
