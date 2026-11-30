/**
 * What the ledger says pays for a charge, read under the charge's row lock.
 */
import {
  assessmentLineItems,
  ledgerEntries,
  rentObligations,
  type ScopedClient,
} from '@propertypro/db';
import { and, eq, inArray, sql } from '@propertypro/db/filters';
import type { LedgerEntryType, PayableType } from '@propertypro/shared';

export interface PayableRef {
  payableType: PayableType;
  payableId: number;
  unitId: number;
}

export interface LockedPayable {
  [key: string]: unknown;
  status: 'pending' | 'paid' | 'partially_paid' | 'overdue' | 'waived';
  paymentIntentId: string | null;
}

/** Lock the charge's row for the rest of the transaction and read it. */
export async function lockPayable(
  tx: ScopedClient,
  payable: Pick<PayableRef, 'payableType' | 'payableId'>,
): Promise<LockedPayable | null> {
  const [row] =
    payable.payableType === 'assessment_line_item'
      ? await tx
          .selectFrom<LockedPayable>(
            assessmentLineItems,
            { status: assessmentLineItems.status, paymentIntentId: assessmentLineItems.paymentIntentId },
            eq(assessmentLineItems.id, payable.payableId),
          )
          .for('update')
      : await tx
          .selectFrom<LockedPayable>(
            rentObligations,
            { status: rentObligations.status, paymentIntentId: rentObligations.paymentIntentId },
            eq(rentObligations.id, payable.payableId),
          )
          .for('update');
  return row ?? null;
}

/**
 * The PaymentIntents whose money still pays for this charge: what each took,
 * less its refunds, plus any refund that did not go through. A dispute takes a
 * payment out only when asked for (`disputes: 'count'`): it decides what may be
 * refunded, but an open dispute does not make a paid charge owed again.
 */
export async function standingPayments(
  tx: ScopedClient,
  payable: PayableRef,
  disputes: 'count' | 'ignore',
): Promise<Set<string | null>> {
  const rows = await tx.selectFrom<{
    entryType: LedgerEntryType;
    amountCents: number;
    metadata: Record<string, unknown>;
  }>(
    ledgerEntries,
    {
      entryType: ledgerEntries.entryType,
      amountCents: ledgerEntries.amountCents,
      metadata: ledgerEntries.metadata,
    },
    and(
      eq(ledgerEntries.unitId, payable.unitId),
      eq(ledgerEntries.sourceType, 'payment'),
      inArray(ledgerEntries.entryType, ['payment', 'refund', 'fee', 'adjustment']),
      sql`${ledgerEntries.metadata}->>'payableType' = ${payable.payableType}`,
      sql`${ledgerEntries.metadata}->>'payableId' = ${String(payable.payableId)}`,
    ),
  );
  const cents = new Map<string | null, number>();
  for (const { entryType, amountCents, metadata } of rows) {
    const movesMoney =
      entryType === 'payment'
      || entryType === 'refund'
      // Convenience fees and their reversals are the other entries of these types.
      || (disputes === 'count' && metadata['stripeDisputeId'] !== undefined)
      || metadata['stripeRefundId'] !== undefined;
    if (!movesMoney) continue;
    const intentId = (metadata['stripePaymentIntentId'] as string | undefined) ?? null;
    cents.set(intentId, (cents.get(intentId) ?? 0) - amountCents);
  }
  return new Set([...cents].filter(([, total]) => total > 0).map(([intentId]) => intentId));
}

/** Whether some OTHER payment still covers this charge. */
export async function hasOtherStandingPayment(
  tx: ScopedClient,
  payable: PayableRef,
  intentId: string | null,
): Promise<boolean> {
  const standing = await standingPayments(tx, payable, 'ignore');
  standing.delete(intentId);
  return standing.size > 0;
}
