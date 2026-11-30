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

/** The PaymentIntents whose money still pays for one charge, with disputes counted or not. */
interface Standing {
  count: ReadonlySet<string | null>;
  ignore: ReadonlySet<string | null>;
}

const keyOf = (type: unknown, id: unknown, unitId: unknown) => `${String(type)}:${String(id)}:${String(unitId)}`;

/**
 * Which PaymentIntents still pay for each of these charges: what each took, less
 * its refunds, plus any refund that did not go through. One read for all of them.
 */
export async function standingByCharge(
  tx: ScopedClient,
  payables: readonly PayableRef[],
): Promise<Map<string, Standing>> {
  if (payables.length === 0) return new Map();
  const rows = await tx.selectFrom<{
    unitId: number;
    entryType: LedgerEntryType;
    amountCents: number;
    metadata: Record<string, unknown>;
  }>(
    ledgerEntries,
    {
      unitId: ledgerEntries.unitId,
      entryType: ledgerEntries.entryType,
      amountCents: ledgerEntries.amountCents,
      metadata: ledgerEntries.metadata,
    },
    and(
      inArray(ledgerEntries.unitId, [...new Set(payables.map((payable) => payable.unitId))]),
      eq(ledgerEntries.sourceType, 'payment'),
      inArray(ledgerEntries.entryType, ['payment', 'refund', 'fee', 'adjustment']),
      inArray(
        sql`${ledgerEntries.metadata}->>'payableId'`,
        [...new Set(payables.map((payable) => String(payable.payableId)))],
      ),
    ),
  );

  const totals = new Map<string, { count: Map<string | null, number>; ignore: Map<string | null, number> }>();
  for (const { unitId, entryType, amountCents, metadata } of rows) {
    const isDispute = metadata['stripeDisputeId'] !== undefined;
    const movesMoney =
      entryType === 'payment'
      || entryType === 'refund'
      // Convenience fees and their reversals are the other entries of these types.
      || isDispute
      || metadata['stripeRefundId'] !== undefined;
    if (!movesMoney) continue;
    const key = keyOf(metadata['payableType'], metadata['payableId'], unitId);
    const total = totals.get(key) ?? { count: new Map(), ignore: new Map() };
    totals.set(key, total);
    const intentId = (metadata['stripePaymentIntentId'] as string | undefined) ?? null;
    total.count.set(intentId, (total.count.get(intentId) ?? 0) - amountCents);
    if (!isDispute) total.ignore.set(intentId, (total.ignore.get(intentId) ?? 0) - amountCents);
  }

  const positive = (cents: Map<string | null, number>) =>
    new Set([...cents].filter(([, held]) => held > 0).map(([intentId]) => intentId));
  return new Map(
    [...totals].map(([key, total]) => [key, { count: positive(total.count), ignore: positive(total.ignore) }]),
  );
}

/**
 * One charge's answer, as a set the caller may change. A dispute takes a payment
 * out only when asked for (`'count'`): it decides what may be refunded, but an
 * open dispute does not make a paid charge owed again.
 */
export function standingOf(
  standing: ReadonlyMap<string, Standing>,
  payable: PayableRef,
  disputes: 'count' | 'ignore',
): Set<string | null> {
  return new Set(standing.get(keyOf(payable.payableType, payable.payableId, payable.unitId))?.[disputes]);
}

export async function standingPayments(
  tx: ScopedClient,
  payable: PayableRef,
  disputes: 'count' | 'ignore',
): Promise<Set<string | null>> {
  return standingOf(await standingByCharge(tx, [payable]), payable, disputes);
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
