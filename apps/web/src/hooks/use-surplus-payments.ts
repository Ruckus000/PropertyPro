'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { JSON_HEADERS, requestJson } from '@/lib/api/request-json';
import { walkPaginated } from '@/lib/api/walk-paginated';
import { FINANCE_KEYS } from '@/hooks/use-finance';

/** A payment that paid for nothing, and what became of its refund. Mirrors the route's contract. */
export interface SurplusPaymentItem {
  id: number;
  unitId: number;
  unitLabel: string;
  payerName: string | null;
  dueDate: string | null;
  amountCents: number;
  refundedCents: number;
  stripeFeeCents: number | null;
  reason: 'duplicate' | 'charge_cancelled';
  status: 'open' | 'pending' | 'refunded' | 'failed';
  unconfirmed: boolean;
  failureReason: string | null;
  automatic: boolean;
  takenBack: boolean;
  paysForCharge: boolean;
  createdAt: string;
  requestedAt: string | null;
}

const surplusKey = (communityId: number) => [...FINANCE_KEYS.all, 'surplus', communityId] as const;
const ruleKey = (communityId: number) => [...FINANCE_KEYS.all, 'refund-rule', communityId] as const;

/** Waiting for a manager to do something. */
export const needsRefund = (payment: SurplusPaymentItem) =>
  (payment.status === 'open' || payment.status === 'failed')
  && !payment.paysForCharge
  && !payment.takenBack;

export function useSurplusPayments(communityId: number) {
  return useQuery({
    queryKey: surplusKey(communityId),
    queryFn: ({ signal }) =>
      walkPaginated<SurplusPaymentItem>(
        '/api/v1/payments/surplus',
        { communityId: String(communityId) },
        { signal },
      ),
    staleTime: 30_000,
    enabled: communityId > 0,
  });
}

/** Refunds one payment, or only asks Stripe what became of a refund. */
export function useSurplusRefund(communityId: number, action: 'refund' | 'check') {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      requestJson<SurplusPaymentItem>(`/api/v1/payments/surplus/${id}/refund`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ communityId, action }),
      }),
    // The answer itself, before the re-read: if that fails, the list must not
    // go on offering what was just done.
    onSuccess: (item) =>
      queryClient.setQueryData<SurplusPaymentItem[]>(surplusKey(communityId), (list) =>
        list?.map((payment) => (payment.id === item.id ? item : payment)),
      ),
    // Settled, not success: an unconfirmed request is an error here and a row
    // that now reads "not confirmed" there.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: surplusKey(communityId) }),
        queryClient.invalidateQueries({ queryKey: FINANCE_KEYS.ledger(communityId).slice(0, 3) }),
        queryClient.invalidateQueries({ queryKey: FINANCE_KEYS.payments(communityId) }),
      ]),
  });
}

/** Reads a payment as the list has it now, which a callback's own render may not show yet. */
export function useReadSurplusPayment(communityId: number) {
  const queryClient = useQueryClient();
  return (id: number) =>
    queryClient
      .getQueryData<SurplusPaymentItem[]>(surplusKey(communityId))
      ?.find((payment) => payment.id === id);
}

export function useRefundRule(communityId: number) {
  return useQuery({
    queryKey: ruleKey(communityId),
    queryFn: () =>
      requestJson<{ autoRefundDuplicates: boolean }>(
        `/api/v1/payments/refund-rule?communityId=${communityId}`,
      ),
    staleTime: 30_000,
    enabled: communityId > 0,
  });
}

export function useUpdateRefundRule(communityId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (autoRefundDuplicates: boolean) =>
      requestJson<{ autoRefundDuplicates: boolean }>('/api/v1/payments/refund-rule', {
        method: 'PATCH',
        headers: JSON_HEADERS,
        body: JSON.stringify({ communityId, autoRefundDuplicates }),
      }),
    onSuccess: (rule) => queryClient.setQueryData(ruleKey(communityId), rule),
  });
}
