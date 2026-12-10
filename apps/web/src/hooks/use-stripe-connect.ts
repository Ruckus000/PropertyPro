'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { ApiRequestError, requestJson } from '@/lib/api/request-json';

export const stripeConnectStatusKey = (communityId: number) =>
  ['stripe-connect-status', communityId] as const;

export interface ConnectStatusData {
  connected: boolean;
  stripeAccountId: string | null;
  onboardingComplete: boolean;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
}

export function useStripeConnectStatus(communityId: number) {
  return useQuery<ConnectStatusData>({
    queryKey: stripeConnectStatusKey(communityId),
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ communityId: String(communityId) });
      return requestJson<ConnectStatusData>(
        `/api/v1/stripe/connect/status?${params.toString()}`,
        { signal },
      );
    },
    staleTime: 30_000,
    retry: false,
  });
}

export interface StripeOnboardingResult {
  onboardingUrl: string;
}

export function useStartStripeOnboarding(communityId: number) {
  return useMutation<StripeOnboardingResult, Error, void>({
    // Not requestJson: a success carries `data` and nothing else we need to wrap.
    // A failure throws `ApiRequestError` with the server's own words, falling
    // back to `Failed to initiate onboarding` when the body has none, so the
    // connection section can show what the server said (`failureMessage`).
    mutationFn: async () => {
      const res = await fetch('/api/v1/stripe/connect/onboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ communityId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: string } };
        throw new ApiRequestError(body.error?.message ?? 'Failed to initiate onboarding', {
          status: res.status,
          ...(body.error?.code === undefined ? {} : { code: body.error.code }),
        });
      }
      const json = await res.json();
      return json.data as StripeOnboardingResult;
    },
  });
}
