import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  ledgerEntriesTable,
  createScopedClientMock,
  postLedgerEntryMock,
  getStripeClientMock,
  insertMock,
  selectFromMock,
  updateMock,
  assessmentLineItemsTable,
  rentObligationsTable,
  rentPaymentsTable,
  leasesTable,
  communitiesTable,
  financeStripeWebhookEventsTable,
  stripeConnectedAccountsTable,
  unitsTable,
  userRolesTable,
  eqMock,
  andMock,
} = vi.hoisted(() => ({
  ledgerEntriesTable: { id: Symbol('ledger_entries.id') },
  createScopedClientMock: vi.fn(),
  postLedgerEntryMock: vi.fn(),
  getStripeClientMock: vi.fn(),
  insertMock: vi.fn(),
  selectFromMock: vi.fn(),
  updateMock: vi.fn(),
  assessmentLineItemsTable: {
    id: Symbol('assessment_line_items.id'),
    unitId: Symbol('assessment_line_items.unit_id'),
    status: Symbol('assessment_line_items.status'),
  },
  rentObligationsTable: {
    id: Symbol('rent_obligations.id'),
    unitId: Symbol('rent_obligations.unit_id'),
    status: Symbol('rent_obligations.status'),
    dueDate: Symbol('rent_obligations.due_date'),
    updatedAt: Symbol('rent_obligations.updated_at'),
  },
  rentPaymentsTable: {
    id: Symbol('rent_payments.id'),
  },
  leasesTable: { id: Symbol('leases.id') },
  communitiesTable: { id: Symbol('communities.id') },
  financeStripeWebhookEventsTable: {
    stripeEventId: Symbol('finance_stripe_webhook_events.stripe_event_id'),
    eventType: Symbol('finance_stripe_webhook_events.event_type'),
  },
  stripeConnectedAccountsTable: { id: Symbol('stripe_connected_accounts.id') },
  unitsTable: { id: Symbol('units.id') },
  userRolesTable: { id: Symbol('user_roles.id') },
  eqMock: vi.fn((column: unknown, value: unknown) => ({ column, value })),
  andMock: vi.fn((...args: unknown[]) => ({ and: args })),
}));

vi.mock('@propertypro/db', () => ({
  assessmentLineItems: assessmentLineItemsTable,
  rentObligations: rentObligationsTable,
  rentPayments: rentPaymentsTable,
  leases: leasesTable,
  assessments: { id: Symbol('assessments.id') },
  communities: communitiesTable,
  createScopedClient: createScopedClientMock,
  financeStripeWebhookEvents: financeStripeWebhookEventsTable,
  getUnitLedgerBalance: vi.fn(),
  ledgerEntries: ledgerEntriesTable,
  listLedgerEntries: vi.fn(),
  logAuditEvent: vi.fn(),
  postLedgerEntry: postLedgerEntryMock,
  stripeConnectedAccounts: stripeConnectedAccountsTable,
  units: unitsTable,
  userRoles: userRolesTable,
}));

// Covered against a real database in integration/surplus-refunds.
vi.mock('@/lib/services/surplus-payment-service', () => ({
  announceListedPayment: vi.fn(),
  handleRefundOutcome: vi.fn(async () => ({ failed: false, behind: false, unrecorded: false })),
  notifyDisputedRefund: vi.fn(),
  recordSurplusPayment: vi.fn(),
  settleSurplusPayment: vi.fn(),
  syncRefundedPayment: vi.fn(),
}));

vi.mock('@propertypro/db/filters', () => ({
  and: andMock,
  asc: vi.fn((v: unknown) => v),
  desc: vi.fn((v: unknown) => v),
  eq: eqMock,
  gte: vi.fn((c: unknown, v: unknown) => ({ c, v })),
  inArray: vi.fn((c: unknown, v: unknown[]) => ({ c, v })),
  lte: vi.fn((c: unknown, v: unknown) => ({ c, v })),
  isNull: vi.fn((column: unknown) => ({ column, isNull: true })),
  notInArray: vi.fn((column: unknown, values: unknown[]) => ({ column, values })),
  sql: vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values })),
}));

vi.mock('@/lib/services/stripe-service', () => ({
  getStripeClient: getStripeClientMock,
}));

vi.mock('@/lib/services/violations-service', () => ({
  markViolationFinePaidForLineItem: vi.fn(),
  reopenViolationFineForLineItem: vi.fn(),
}));

vi.mock('@/lib/services/oauth-state', () => ({
  signPayload: vi.fn(),
  verifySignature: vi.fn(),
}));

vi.mock('@/lib/finance/common', () => ({
  requirePaymentsEnabled: vi.fn(),
  parseDateOnly: vi.fn((v: string) => v),
}));

vi.mock('@/lib/units/actor-units', () => ({
  listActorUnitIds: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/lib/utils/finance-pdf', () => ({
  generateFinanceStatementPdf: vi.fn(),
}));

vi.mock('@/lib/services/csv-export', () => ({
  generateCSV: vi.fn(),
}));

import {
  getCommunityFeePolicy,
  getStoredFeePolicyPreference,
  createPaymentIntentForLineItem,
  isPaymentSettledOrInFlight,
  updatePaymentIntentFee,
  processFinanceStripeEvent,
} from '../../src/lib/services/finance-service';

/** A select is awaited directly, or locked first with `.for('update')`. */
const selectFromWithLock = (...args: unknown[]) => {
  // These cases have no earlier payment on the ledger.
  const rows = (
    args[0] === ledgerEntriesTable ? Promise.resolve([]) : selectFromMock(...args)
  ) as Promise<unknown>;
  return Object.assign(Promise.resolve(rows), { for: () => rows });
};

interface MockScopedClient {
  insert: typeof insertMock;
  selectFrom: typeof selectFromWithLock;
  update: typeof updateMock;
  logAudit: () => Promise<void>;
  transaction: <T>(fn: (tx: MockScopedClient) => Promise<T>) => Promise<T>;
}

function makeScopedClient(): MockScopedClient {
  return {
    insert: insertMock,
    selectFrom: selectFromWithLock,
    update: updateMock,
    logAudit: async () => {},
    // The webhook writes through the transaction's client; run it inline.
    transaction: (fn) => fn(makeScopedClient()),
  };
}

function makeEvent(
  type: string,
  id: string,
  payload: Record<string, unknown>,
  previousAttributes?: Record<string, unknown>,
): Stripe.Event {
  return {
    id,
    type,
    created: 1,
    object: 'event',
    data: {
      object: payload as Stripe.Event.Data.Object,
      ...(previousAttributes ? { previous_attributes: previousAttributes } : {}),
    },
  } as unknown as Stripe.Event;
}

describe('getCommunityFeePolicy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createScopedClientMock.mockImplementation(() => makeScopedClient());
  });

  // ── owner_pays is retired (F-16) ────────────────────────────────────────
  //
  // This block previously asserted the OPPOSITE — that a stored `owner_pays`
  // was honoured. That mode charged the resident a card-rate processing fee,
  // and `payment_method_types` includes 'card', which includes DEBIT; Visa and
  // Mastercard rules prohibit surcharging debit outright, and they bind us
  // through the Stripe agreement where the remedy is losing card acceptance.
  //
  // The stored value is deliberately NOT deleted — a migration over a JSONB
  // blob to reverse a product decision is the wrong trade, and the settings UI
  // reads it back to tell a PM their old choice is no longer used.

  it('IGNORES a stored owner_pays and returns association_absorbs', async () => {
    selectFromMock.mockResolvedValue([{ communitySettings: { paymentFeePolicy: 'owner_pays' } }]);
    const policy = await getCommunityFeePolicy(11);
    expect(policy).toBe('association_absorbs');
  });

  it('still reads the stored preference back, for settings copy', async () => {
    selectFromMock.mockResolvedValue([{ communitySettings: { paymentFeePolicy: 'owner_pays' } }]);
    expect(await getStoredFeePolicyPreference(11)).toBe('owner_pays');
  });

  it('returns association_absorbs when set in community settings', async () => {
    selectFromMock.mockResolvedValue([{ communitySettings: { paymentFeePolicy: 'association_absorbs' } }]);
    const policy = await getCommunityFeePolicy(11);
    expect(policy).toBe('association_absorbs');
  });

  it('defaults to association_absorbs when key is missing', async () => {
    selectFromMock.mockResolvedValue([{ communitySettings: {} }]);
    const policy = await getCommunityFeePolicy(11);
    expect(policy).toBe('association_absorbs');
  });

  it('defaults to association_absorbs when communitySettings is null', async () => {
    selectFromMock.mockResolvedValue([{ communitySettings: null }]);
    const policy = await getCommunityFeePolicy(11);
    expect(policy).toBe('association_absorbs');
  });
});

describe('updatePaymentIntentFee', () => {
  let paymentIntentsRetrieve: ReturnType<typeof vi.fn>;
  let paymentIntentsUpdate: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    createScopedClientMock.mockImplementation(() => makeScopedClient());

    paymentIntentsRetrieve = vi.fn();
    paymentIntentsUpdate = vi.fn().mockResolvedValue({ id: 'pi_test' });
    getStripeClientMock.mockReturnValue({
      paymentIntents: {
        retrieve: paymentIntentsRetrieve,
        update: paymentIntentsUpdate,
      },
    });
  });

  // A community that still has `owner_pays` stored. It used to produce a $15.25
  // convenience fee charged to the resident; it now produces none, because the
  // mode is retired (F-16). Kept as an owner_pays fixture ON PURPOSE — the
  // regression worth guarding is "a stored owner_pays comes back to life".
  it('charges the resident NOTHING even when owner_pays is stored', async () => {
    paymentIntentsRetrieve.mockResolvedValue({
      id: 'pi_test',
      status: 'requires_payment_method',
      metadata: {
        communityId: '11',
        baseAmountCents: '50000',
      },
    });
    selectFromMock.mockResolvedValue([
      { communitySettings: { paymentFeePolicy: 'owner_pays' }, stripeAccountId: 'acct_assoc' },
    ]);

    const result = await updatePaymentIntentFee(11, 'pi_test', 'card', 'user-1');

    expect(result.convenienceFeeCents).toBe(0);
    expect(result.totalChargeCents).toBe(50000);
    expect(paymentIntentsUpdate).toHaveBeenCalledWith(
      'pi_test',
      expect.objectContaining({ amount: 50000 }),
      // Direct charge: the PI lives on the association's account (F-15).
      { stripeAccount: 'acct_assoc' },
    );
  });

  it.each(['card', 'us_bank_account'] as const)('takes NO application fee on %s: Stripe already deducts processing from the association', async (method) => {
    paymentIntentsRetrieve.mockResolvedValue({
      id: 'pi_test',
      status: 'requires_payment_method',
      metadata: {
        communityId: '11',
        baseAmountCents: '50000',
      },
    });
    selectFromMock.mockResolvedValue([
      {
        communitySettings: { paymentFeePolicy: 'association_absorbs' },
        stripeAccountId: 'acct_assoc',
      },
    ]);

    const result = await updatePaymentIntentFee(11, 'pi_test', method, 'user-1');

    expect(result.convenienceFeeCents).toBe(0);
    expect(result.totalChargeCents).toBe(50000);
    expect(paymentIntentsUpdate).toHaveBeenCalledWith(
      'pi_test',
      expect.objectContaining({ amount: 50000 }),
      { stripeAccount: 'acct_assoc' },
    );
    expect(paymentIntentsUpdate.mock.calls[0]![1]).not.toHaveProperty('application_fee_amount');
  });

  it('RETRIEVES the payment intent from the connected account', async () => {
    // Without the request option this raises `No such payment_intent` — a
    // failure that reads like a missing record rather than a missing header.
    paymentIntentsRetrieve.mockResolvedValue({
      id: 'pi_test',
      status: 'requires_payment_method',
      metadata: { communityId: '11', baseAmountCents: '50000' },
    });
    selectFromMock.mockResolvedValue([
      { communitySettings: {}, stripeAccountId: 'acct_assoc' },
    ]);

    await updatePaymentIntentFee(11, 'pi_test', 'card', 'user-1');

    expect(paymentIntentsRetrieve).toHaveBeenCalledWith('pi_test', undefined, {
      stripeAccount: 'acct_assoc',
    });
  });

  it('rejects PI with mismatched communityId', async () => {
    paymentIntentsRetrieve.mockResolvedValue({
      id: 'pi_test',
      status: 'requires_payment_method',
      metadata: { communityId: '99', baseAmountCents: '50000' },
    });

    await expect(
      updatePaymentIntentFee(11, 'pi_test', 'card', 'user-1'),
    ).rejects.toThrow('Payment intent does not belong to this community');
  });

  it('rejects already-confirmed PI', async () => {
    paymentIntentsRetrieve.mockResolvedValue({
      id: 'pi_test',
      status: 'succeeded',
      metadata: { communityId: '11', baseAmountCents: '50000' },
    });

    await expect(
      updatePaymentIntentFee(11, 'pi_test', 'card', 'user-1'),
    ).rejects.toThrow('Payment intent cannot be updated');
  });
});

describe('processFinanceStripeEvent — convenience fee handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createScopedClientMock.mockImplementation(() => makeScopedClient());
    insertMock.mockResolvedValue([{ id: 1 }]);
    updateMock.mockResolvedValue([{ id: 44 }]);
    postLedgerEntryMock.mockResolvedValue({ id: 991 });
  });

  it('posts fee ledger entry when convenienceFeeCents > 0 in metadata', async () => {
    const paymentIntentRetrieve = vi.fn().mockResolvedValue({
      id: 'pi_fee_1',
      metadata: {
        communityId: '11',
        lineItemId: '44',
        unitId: '88',
        userId: 'user-11',
        convenienceFeeCents: '1525',
        paymentMethod: 'card',
      },
      amount_received: 51525,
      amount: 51525,
      latest_charge: 'ch_fee_1',
    });
    const chargesRetrieve = vi.fn().mockResolvedValue({
      id: 'ch_fee_1',
      amount: 51525,
      amount_refunded: 0,
      balance_transaction: {
        fee: 1524,
      },
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { retrieve: paymentIntentRetrieve },
      charges: { retrieve: chargesRetrieve },
    });

    selectFromMock.mockResolvedValue([{
      id: 44,
      assessmentId: 7,
      communityId: 11,
      unitId: 88,
      amountCents: 50000,
      dueDate: '2026-01-15',
      status: 'pending',
      paidAt: null,
      paymentIntentId: null,
      lateFeeCents: 0,
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
    }]);

    await processFinanceStripeEvent(
      makeEvent('payment_intent.succeeded', 'evt_fee_1', { id: 'pi_fee_1' }),
    );

    // Should post 2 ledger entries: payment + fee
    expect(postLedgerEntryMock).toHaveBeenCalledTimes(2);

    // First call: payment entry
    expect(postLedgerEntryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        entryType: 'payment',
        amountCents: -51525,
        metadata: expect.objectContaining({
          stripeFeeActualCents: 1524,
          paymentMethod: 'card',
        }),
      }),
    );

    // Second call: convenience fee entry
    expect(postLedgerEntryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        entryType: 'fee',
        amountCents: 1525,
        description: 'Convenience fee for online payment',
        metadata: expect.objectContaining({
          convenienceFeeCents: 1525,
          paymentMethod: 'card',
        }),
      }),
    );
  });

  it('does NOT post fee ledger entry when convenienceFeeCents is 0', async () => {
    const paymentIntentRetrieve = vi.fn().mockResolvedValue({
      id: 'pi_nofee_1',
      metadata: {
        communityId: '11',
        lineItemId: '44',
        unitId: '88',
        userId: 'user-11',
        convenienceFeeCents: '0',
        paymentMethod: 'us_bank_account',
      },
      amount_received: 50000,
      amount: 50000,
      latest_charge: 'ch_nofee_1',
    });
    const chargesRetrieve = vi.fn().mockResolvedValue({
      id: 'ch_nofee_1',
      amount: 50000,
      amount_refunded: 0,
      balance_transaction: { fee: 400 },
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { retrieve: paymentIntentRetrieve },
      charges: { retrieve: chargesRetrieve },
    });

    selectFromMock.mockResolvedValue([{
      id: 44, assessmentId: 7, communityId: 11, unitId: 88,
      amountCents: 50000, dueDate: '2026-01-15', status: 'pending',
      paidAt: null, paymentIntentId: null, lateFeeCents: 0,
      createdAt: new Date(), updatedAt: new Date(),
    }]);

    await processFinanceStripeEvent(
      makeEvent('payment_intent.succeeded', 'evt_nofee_1', { id: 'pi_nofee_1' }),
    );

    // Only 1 ledger entry: payment (no fee)
    expect(postLedgerEntryMock).toHaveBeenCalledTimes(1);
    expect(postLedgerEntryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ entryType: 'payment' }),
    );
  });

  it('does not include non-refundable language in refund description', async () => {
    const paymentIntentRetrieve = vi.fn().mockResolvedValue({
      id: 'pi_refund_1',
      metadata: {
        communityId: '11',
        lineItemId: '44',
        unitId: '88',
        userId: 'user-11',
        convenienceFeeCents: '1525',
      },
    });
    const chargesRetrieve = vi.fn().mockResolvedValue({
      id: 'ch_refund_1',
      amount: 51525,
      amount_refunded: 51525,
      payment_intent: {
        id: 'pi_refund_1',
        metadata: {
          communityId: '11',
          lineItemId: '44',
          unitId: '88',
          userId: 'user-11',
          convenienceFeeCents: '1525',
        },
      },
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { retrieve: paymentIntentRetrieve },
      charges: { retrieve: chargesRetrieve },
    });

    selectFromMock.mockResolvedValue([{
      id: 44, assessmentId: 7, communityId: 11, unitId: 88,
      amountCents: 50000, dueDate: '2026-01-15', status: 'paid',
      paidAt: new Date(), paymentIntentId: 'pi_refund_1', lateFeeCents: 0,
      createdAt: new Date(), updatedAt: new Date(),
    }]);

    await processFinanceStripeEvent(
      makeEvent('charge.refunded', 'evt_refund_1', {
        id: 'ch_refund_1',
        amount: 51525,
        amount_refunded: 51525,
      }, { amount_refunded: 0 }),
    );

    expect(postLedgerEntryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        entryType: 'refund',
        description: expect.not.stringContaining('non-refundable'),
      }),
    );
  });

  it('reverses convenience fee ledger entry on full refund', async () => {
    const paymentIntentRetrieve = vi.fn().mockResolvedValue({
      id: 'pi_refund_2',
      metadata: {
        communityId: '11',
        lineItemId: '44',
        unitId: '88',
        userId: 'user-11',
        convenienceFeeCents: '1525',
      },
    });
    const chargesRetrieve = vi.fn().mockResolvedValue({
      id: 'ch_refund_2',
      amount: 51525,
      amount_refunded: 51525,
      payment_intent: {
        id: 'pi_refund_2',
        metadata: {
          communityId: '11',
          lineItemId: '44',
          unitId: '88',
          userId: 'user-11',
          convenienceFeeCents: '1525',
        },
      },
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { retrieve: paymentIntentRetrieve },
      charges: { retrieve: chargesRetrieve },
    });

    selectFromMock.mockResolvedValue([{
      id: 44, assessmentId: 7, communityId: 11, unitId: 88,
      amountCents: 50000, dueDate: '2026-01-15', status: 'paid',
      paidAt: new Date(), paymentIntentId: 'pi_refund_2', lateFeeCents: 0,
      createdAt: new Date(), updatedAt: new Date(),
    }]);

    await processFinanceStripeEvent(
      makeEvent('charge.refunded', 'evt_refund_2', {
        id: 'ch_refund_2',
        amount: 51525,
        amount_refunded: 51525,
      }, { amount_refunded: 0 }),
    );

    // Should post 2 ledger entries: refund + fee reversal adjustment
    expect(postLedgerEntryMock).toHaveBeenCalledTimes(2);

    // First call: refund entry
    expect(postLedgerEntryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        entryType: 'refund',
        amountCents: 51525,
      }),
    );

    // Second call: fee reversal adjustment
    expect(postLedgerEntryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        entryType: 'adjustment',
        amountCents: -1525,
        description: expect.stringContaining('Convenience fee reversal'),
        metadata: expect.objectContaining({
          reason: 'full_refund_fee_reversal',
          convenienceFeeCents: 1525,
        }),
      }),
    );
  });

  it('does NOT reverse convenience fee on partial refund', async () => {
    const paymentIntentRetrieve = vi.fn().mockResolvedValue({
      id: 'pi_partial_1',
      metadata: {
        communityId: '11',
        lineItemId: '44',
        unitId: '88',
        userId: 'user-11',
        convenienceFeeCents: '1525',
      },
    });
    const chargesRetrieve = vi.fn().mockResolvedValue({
      id: 'ch_partial_1',
      amount: 51525,
      amount_refunded: 25000, // partial refund
      payment_intent: {
        id: 'pi_partial_1',
        metadata: {
          communityId: '11',
          lineItemId: '44',
          unitId: '88',
          userId: 'user-11',
          convenienceFeeCents: '1525',
        },
      },
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { retrieve: paymentIntentRetrieve },
      charges: { retrieve: chargesRetrieve },
    });

    selectFromMock.mockResolvedValue([{
      id: 44, assessmentId: 7, communityId: 11, unitId: 88,
      amountCents: 50000, dueDate: '2026-01-15', status: 'paid',
      paidAt: new Date(), paymentIntentId: 'pi_partial_1', lateFeeCents: 0,
      createdAt: new Date(), updatedAt: new Date(),
    }]);

    await processFinanceStripeEvent(
      makeEvent('charge.refunded', 'evt_partial_1', {
        id: 'ch_partial_1',
        amount: 51525,
        amount_refunded: 25000,
      }, { amount_refunded: 0 }),
    );

    // Only 1 ledger entry: refund (no fee reversal for partial)
    expect(postLedgerEntryMock).toHaveBeenCalledTimes(1);
    expect(postLedgerEntryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ entryType: 'refund', amountCents: 25000 }),
    );
  });

  it('posts incremental (not cumulative) refund amount on second partial refund', async () => {
    // Scenario: $500 charge ($515.25 with fee), two $250 partial refunds.
    // Second event has cumulative amount_refunded=50000 but previous=25000,
    // so the incremental refund for this event is only $250.
    const piMetadata = {
      communityId: '11',
      lineItemId: '44',
      unitId: '88',
      userId: 'user-11',
      convenienceFeeCents: '1525',
    };
    const chargesRetrieve = vi.fn().mockResolvedValue({
      id: 'ch_multi_1',
      amount: 51525,
      amount_refunded: 50000,
      payment_intent: { id: 'pi_multi_1', metadata: piMetadata },
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { retrieve: vi.fn().mockResolvedValue({ id: 'pi_multi_1', metadata: piMetadata }) },
      charges: { retrieve: chargesRetrieve },
    });

    selectFromMock.mockResolvedValue([{
      id: 44, assessmentId: 7, communityId: 11, unitId: 88,
      amountCents: 50000, dueDate: '2026-01-15', status: 'paid',
      paidAt: new Date(), paymentIntentId: 'pi_multi_1', lateFeeCents: 0,
      createdAt: new Date(), updatedAt: new Date(),
    }]);

    // Second partial refund: cumulative 50000, previous was 25000 → incremental 25000
    await processFinanceStripeEvent(
      makeEvent('charge.refunded', 'evt_multi_2', {
        id: 'ch_multi_1',
        amount: 51525,
        amount_refunded: 50000,
      }, { amount_refunded: 25000 }),
    );

    // Refund ledger entry should be the INCREMENTAL amount (25000), not cumulative (50000)
    expect(postLedgerEntryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        entryType: 'refund',
        amountCents: 25000,
      }),
    );

    // Not a full refund (50000 < 51525), so no fee reversal
    expect(postLedgerEntryMock).toHaveBeenCalledTimes(1);
  });

  it('reverses fee when sequential partials reach full refund', async () => {
    // Two $257.63 partial refunds on $515.25 charge → full refund on second event
    const piMetadata = {
      communityId: '11',
      lineItemId: '44',
      unitId: '88',
      userId: 'user-11',
      convenienceFeeCents: '1525',
    };
    const chargesRetrieve = vi.fn().mockResolvedValue({
      id: 'ch_seq_1',
      amount: 51525,
      amount_refunded: 51525,
      payment_intent: { id: 'pi_seq_1', metadata: piMetadata },
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { retrieve: vi.fn().mockResolvedValue({ id: 'pi_seq_1', metadata: piMetadata }) },
      charges: { retrieve: chargesRetrieve },
    });

    selectFromMock.mockResolvedValue([{
      id: 44, assessmentId: 7, communityId: 11, unitId: 88,
      amountCents: 50000, dueDate: '2026-01-15', status: 'paid',
      paidAt: new Date(), paymentIntentId: 'pi_seq_1', lateFeeCents: 0,
      createdAt: new Date(), updatedAt: new Date(),
    }]);

    // Second partial that completes the full refund:
    // cumulative 51525 (full), previous was 25763 → incremental 25762
    await processFinanceStripeEvent(
      makeEvent('charge.refunded', 'evt_seq_2', {
        id: 'ch_seq_1',
        amount: 51525,
        amount_refunded: 51525,
      }, { amount_refunded: 25763 }),
    );

    // Should post 2 entries: incremental refund + fee reversal
    expect(postLedgerEntryMock).toHaveBeenCalledTimes(2);

    // Refund entry uses incremental amount (51525 - 25763 = 25762)
    expect(postLedgerEntryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        entryType: 'refund',
        amountCents: 25762,
      }),
    );

    // Fee reversal triggers because event snapshot shows full refund
    expect(postLedgerEntryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        entryType: 'adjustment',
        amountCents: -1525,
        metadata: expect.objectContaining({ reason: 'full_refund_fee_reversal' }),
      }),
    );
  });

  it('skips ledger entries when incremental refund computes to zero', async () => {
    // Defensive: if previous_attributes.amount_refunded equals charge.amount_refunded,
    // the incremental is 0. Should skip without posting any ledger entries or
    // modifying line item status.
    const piMetadata = {
      communityId: '11',
      lineItemId: '44',
      unitId: '88',
      userId: 'user-11',
      convenienceFeeCents: '1525',
    };
    const chargesRetrieve = vi.fn().mockResolvedValue({
      id: 'ch_zero_1',
      amount: 51525,
      amount_refunded: 25000,
      payment_intent: { id: 'pi_zero_1', metadata: piMetadata },
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { retrieve: vi.fn().mockResolvedValue({ id: 'pi_zero_1', metadata: piMetadata }) },
      charges: { retrieve: chargesRetrieve },
    });

    selectFromMock.mockResolvedValue([{
      id: 44, assessmentId: 7, communityId: 11, unitId: 88,
      amountCents: 50000, dueDate: '2026-01-15', status: 'paid',
      paidAt: new Date(), paymentIntentId: 'pi_zero_1', lateFeeCents: 0,
      createdAt: new Date(), updatedAt: new Date(),
    }]);

    // Event where previous_attributes equals current → incremental = 0
    await processFinanceStripeEvent(
      makeEvent('charge.refunded', 'evt_zero_1', {
        id: 'ch_zero_1',
        amount: 51525,
        amount_refunded: 25000,
      }, { amount_refunded: 25000 }),
    );

    // No ledger entries posted
    expect(postLedgerEntryMock).not.toHaveBeenCalled();
    // Line item status NOT modified (guard fires before status update)
    expect(updateMock).not.toHaveBeenCalled();
  });
});

describe('createPaymentIntentForLineItem metadata contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createScopedClientMock.mockImplementation(() => makeScopedClient());
    selectFromMock.mockImplementation((table: unknown) => {
      if (table === assessmentLineItemsTable) {
        return Promise.resolve([{
          id: 44,
          assessmentId: 7,
          communityId: 11,
          unitId: 88,
          amountCents: 50000,
          dueDate: '2026-01-15',
          status: 'pending',
          paidAt: null,
          paymentIntentId: null,
          lateFeeCents: 1250,
          createdAt: new Date('2026-01-01'),
          updatedAt: new Date('2026-01-01'),
        }]);
      }
      if (table === stripeConnectedAccountsTable) {
        return Promise.resolve([{
          id: 1,
          communityId: 11,
          stripeAccountId: 'acct_123',
          onboardingComplete: true,
          chargesEnabled: true,
          payoutsEnabled: true,
        }]);
      }
      if (table === communitiesTable) {
        return Promise.resolve([{ communitySettings: { paymentFeePolicy: 'owner_pays' } }]);
      }
      return Promise.resolve([]);
    });
    updateMock.mockResolvedValue([{ id: 44 }]);
  });

  it('sends neutral payable metadata and keeps legacy lineItemId', async () => {
    const paymentIntentsCreate = vi.fn().mockResolvedValue({
      id: 'pi_payable_1',
      client_secret: 'cs_test_1',
      currency: 'usd',
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { create: paymentIntentsCreate },
    });

    await createPaymentIntentForLineItem(11, {
      lineItemId: 44,
      actorUserId: 'user-11',
    });

    expect(paymentIntentsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({
          payableType: 'assessment_line_item',
          payableId: '44',
          payableSourceType: 'assessment',
          payableSourceId: '44',
          lineItemId: '44',
        }),
      }),
      // DIRECT charge (F-15): created on the association's own account, so the
      // funds never transit PropertyPro's Stripe balance and a chargeback hits
      // the association rather than us.
      expect.objectContaining({ stripeAccount: 'acct_123' }),
    );

    // `transfer_data` is what made it a DESTINATION charge. Its absence is the
    // whole point of the change, so assert it explicitly rather than relying on
    // objectContaining, which would happily ignore it.
    expect(paymentIntentsCreate.mock.calls[0]![0]).not.toHaveProperty('transfer_data');
  });

  it('creates rent payable intents with rent metadata contract', async () => {
    selectFromMock.mockImplementation((table: unknown) => {
      if (table === rentObligationsTable) {
        return Promise.resolve([{
          id: 77,
          leaseId: 5,
          communityId: 11,
          unitId: 88,
          dueDate: '2026-01-01',
          amountCents: 160000,
          status: 'pending',
          createdAt: new Date('2026-01-01'),
          updatedAt: new Date('2026-01-01'),
        }]);
      }
      if (table === stripeConnectedAccountsTable) {
        return Promise.resolve([{
          id: 1,
          communityId: 11,
          stripeAccountId: 'acct_123',
          onboardingComplete: true,
          chargesEnabled: true,
          payoutsEnabled: true,
        }]);
      }
      if (table === communitiesTable) {
        return Promise.resolve([{ communitySettings: { paymentFeePolicy: 'owner_pays' } }]);
      }
      return Promise.resolve([]);
    });

    const paymentIntentsCreate = vi.fn().mockResolvedValue({
      id: 'pi_rent_1',
      client_secret: 'cs_rent_1',
      currency: 'usd',
    });
    getStripeClientMock.mockReturnValue({
      paymentIntents: { create: paymentIntentsCreate },
    });

    await createPaymentIntentForLineItem(11, {
      payableType: 'rent_obligation',
      payableId: 77,
      lineItemId: 77,
      actorUserId: 'user-11',
    });

    expect(paymentIntentsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({
          payableType: 'rent_obligation',
          payableId: '77',
          payableSourceType: 'rent',
          payableSourceId: '77',
        }),
      }),
      expect.objectContaining({ stripeAccount: 'acct_123' }),
    );
    expect(updateMock).not.toHaveBeenCalledWith(
      assessmentLineItemsTable,
      expect.anything(),
      expect.anything(),
    );
  });
});

describe('isPaymentSettledOrInFlight', () => {
  const retrieve = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    createScopedClientMock.mockImplementation(() => makeScopedClient());
    selectFromMock.mockResolvedValue([{
      id: 1, communityId: 11, stripeAccountId: 'acct_123',
      onboardingComplete: true, chargesEnabled: true, payoutsEnabled: true,
    }]);
    getStripeClientMock.mockReturnValue({ paymentIntents: { retrieve } });
  });

  it.each([
    ['a bank debit clearing', { status: 'processing' }, true],
    ['a payment not yet recorded', { status: 'succeeded', latest_charge: { amount: 5, amount_refunded: 0 } }, true],
    ['a fully refunded payment', { status: 'succeeded', latest_charge: { amount: 5, amount_refunded: 5 } }, false],
    ['a form nobody submitted', { status: 'requires_payment_method' }, false],
    ['a canceled payment', { status: 'canceled' }, false],
  ])('%s -> %s', async (_name, intent, expected) => {
    retrieve.mockResolvedValue(intent);
    expect(await isPaymentSettledOrInFlight(11, 'pi_1')).toBe(expected);
    expect(retrieve).toHaveBeenCalledWith(
      'pi_1', { expand: ['latest_charge'] }, expect.objectContaining({ stripeAccount: 'acct_123' }),
    );
  });

  it('reads a payment its account no longer has as not in flight', async () => {
    retrieve.mockRejectedValue({ code: 'resource_missing' });
    expect(await isPaymentSettledOrInFlight(11, 'pi_1')).toBe(false);
  });

  it('refuses to answer when Stripe cannot', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    retrieve.mockRejectedValue(new Error('network down'));
    await expect(isPaymentSettledOrInFlight(11, 'pi_1')).rejects.toThrow("couldn't check");
    errorSpy.mockRestore();
  });
});
