import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  createScopedClientMock,
  postLedgerEntryMock,
  getStripeClientMock,
  insertMock,
  selectFromMock,
  updateMock,
  logAuditMock,
  transactionState,
  assessmentLineItemsTable,
  rentObligationsTable,
  rentPaymentsTable,
  assessmentsTable,
  financeStripeWebhookEventsTable,
  violationFinesTable,
  violationsTable,
  stripeConnectedAccountsTable,
  ledgerEntriesTable,
  unitsTable,
  userRolesTable,
  usersTable,
  communitiesTable,
  sendEmailMock,
  eqMock,
  andMock,
  ascMock,
  descMock,
  gteMock,
  inArrayMock,
  lteMock,
} = vi.hoisted(() => ({
  createScopedClientMock: vi.fn(),
  postLedgerEntryMock: vi.fn(),
  getStripeClientMock: vi.fn(),
  insertMock: vi.fn(),
  selectFromMock: vi.fn(),
  updateMock: vi.fn(),
  logAuditMock: vi.fn(),
  // Every write made through a client that is NOT the one a
  // `scoped.transaction` callback received, so a test can tell whether the
  // writes went through the transaction.
  transactionState: { writesOutside: [] as string[] },
  assessmentLineItemsTable: {
    id: Symbol('assessment_line_items.id'),
    unitId: Symbol('assessment_line_items.unit_id'),
  },
  rentObligationsTable: {
    id: Symbol('rent_obligations.id'),
    unitId: Symbol('rent_obligations.unit_id'),
    status: Symbol('rent_obligations.status'),
  },
  rentPaymentsTable: { id: Symbol('rent_payments.id') },
  assessmentsTable: { id: Symbol('assessments.id') },
  financeStripeWebhookEventsTable: {
    stripeEventId: Symbol('finance_stripe_webhook_events.stripe_event_id'),
    eventType: Symbol('finance_stripe_webhook_events.event_type'),
  },
  violationFinesTable: {
    id: Symbol('violation_fines.id'),
    status: Symbol('violation_fines.status'),
    amountCents: Symbol('violation_fines.amount_cents'),
    violationId: Symbol('violation_fines.violation_id'),
    issuedAt: Symbol('violation_fines.issued_at'),
    lineItemId: Symbol('violation_fines.line_item_id'),
  },
  violationsTable: {
    id: Symbol('violations.id'),
    unitId: Symbol('violations.unit_id'),
  },
  stripeConnectedAccountsTable: {
    id: Symbol('stripe_connected_accounts.id'),
    stripeAccountId: Symbol('stripe_connected_accounts.stripe_account_id'),
  },
  ledgerEntriesTable: {
    id: Symbol('ledger_entries.id'),
    entryType: Symbol('ledger_entries.entry_type'),
    amountCents: Symbol('ledger_entries.amount_cents'),
    sourceType: Symbol('ledger_entries.source_type'),
    sourceId: Symbol('ledger_entries.source_id'),
  },
  unitsTable: { id: Symbol('units.id') },
  userRolesTable: { id: Symbol('user_roles.id') },
  usersTable: { id: Symbol('users.id'), email: Symbol('users.email'), fullName: Symbol('users.full_name') },
  communitiesTable: { name: Symbol('communities.name') },
  sendEmailMock: vi.fn(),
  eqMock: vi.fn((column: unknown, value: unknown) => ({ column, value })),
  andMock: vi.fn((...args: unknown[]) => ({ and: args })),
  ascMock: vi.fn((value: unknown) => value),
  descMock: vi.fn((value: unknown) => value),
  gteMock: vi.fn((column: unknown, value: unknown) => ({ column, value })),
  inArrayMock: vi.fn((column: unknown, values: unknown[]) => ({ column, values })),
  lteMock: vi.fn((column: unknown, value: unknown) => ({ column, value })),
}));

vi.mock('@propertypro/db', () => ({
  assessmentLineItems: assessmentLineItemsTable,
  rentObligations: rentObligationsTable,
  rentPayments: rentPaymentsTable,
  assessments: assessmentsTable,
  createScopedClient: createScopedClientMock,
  financeStripeWebhookEvents: financeStripeWebhookEventsTable,
  getUnitLedgerBalance: vi.fn(),
  listLedgerEntries: vi.fn(),
  logAuditEvent: vi.fn(),
  postLedgerEntry: postLedgerEntryMock,
  violationFines: violationFinesTable,
  violations: violationsTable,
  stripeConnectedAccounts: stripeConnectedAccountsTable,
  ledgerEntries: ledgerEntriesTable,
  units: unitsTable,
  userRoles: userRolesTable,
  users: usersTable,
  communities: communitiesTable,
}));

vi.mock('@propertypro/email', () => ({
  AssessmentPaymentReceivedEmail: (props: unknown) => ({ type: 'AssessmentPaymentReceivedEmail', props }),
  sendEmail: sendEmailMock,
}));

const { captureMessageMock } = vi.hoisted(() => ({ captureMessageMock: vi.fn() }));
vi.mock('@sentry/nextjs', () => ({ captureMessage: captureMessageMock, captureException: vi.fn() }));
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
  asc: ascMock,
  desc: descMock,
  eq: eqMock,
  gte: gteMock,
  inArray: inArrayMock,
  lte: lteMock,
  isNull: vi.fn((column: unknown) => ({ column, isNull: true })),
  notInArray: vi.fn((column: unknown, values: unknown[]) => ({ column, values })),
  sql: vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values })),
}));

vi.mock('@/lib/services/stripe-service', () => ({
  getStripeClient: getStripeClientMock,
}));

vi.mock('@propertypro/db/unsafe', () => ({
  createUnscopedClient: vi.fn(() => ({})),
}));

import {
  describePaymentForReceipt,
  DisputeOpeningNotYetRecorded,
  processFinanceStripeEvent,
} from '../../src/lib/services/finance-service';
import { drizzleUniqueViolation } from '../helpers/pg-errors';

/** A select is awaited directly, or locked first with `.for('update')`. */
const selectFromWithLock = (...args: unknown[]) => {
  const rows = selectFromMock(...args) as Promise<unknown>;
  return Object.assign(Promise.resolve(rows), { for: () => rows });
};

interface MockScopedClient {
  /** True only for the client a `transaction` callback receives. */
  inTransaction: boolean;
  insert: typeof insertMock;
  selectFrom: typeof selectFromWithLock;
  update: typeof updateMock;
  logAudit: typeof logAuditMock;
  transaction: <T>(fn: (tx: MockScopedClient) => Promise<T>) => Promise<T>;
}

function makeScopedClient(inTransaction = false): MockScopedClient {
  // Records a write made through a client outside the transaction, then forwards it.
  const track = <A extends unknown[], R>(name: string, mock: (...args: A) => R) =>
    (...args: A): R => {
      if (!inTransaction) transactionState.writesOutside.push(name);
      return mock(...args);
    };
  return {
    inTransaction,
    insert: track('insert', insertMock),
    selectFrom: selectFromWithLock,
    update: track('update', updateMock),
    logAudit: track('logAudit', logAuditMock),
    // Stands in for a real transaction: the callback gets its own client, and
    // an error it throws propagates, as a rollback would. Rollback itself is
    // the driver's job; scoped-client.test.ts pins that the callback's client
    // runs on the transaction handle.
    async transaction(fn) {
      return fn(makeScopedClient(true));
    },
  } as MockScopedClient;
}

function makeEvent(
  type: string,
  id: string,
  payload: Record<string, unknown>,
  // Two `charge.refunded` call sites pass a fourth argument that reads as
  // `previous_attributes`. This helper has never placed it on the event, so
  // those cases exercise the "previous_attributes missing" branch. Declared
  // (and still ignored) so making the file type-check changes no behaviour.
  _previousAttributes?: Record<string, unknown>,
): Stripe.Event {
  return {
    id,
    type,
    created: 1,
    object: 'event',
    data: { object: payload as Stripe.Event.Data.Object },
  } as unknown as Stripe.Event;
}

/**
 * Makes community 11's connected Stripe account `accountId`, keeping whatever
 * the current selectFrom stub answers for every other table.
 */
function connectCommunityTo(accountId: string | null) {
  const previous = selectFromMock.getMockImplementation();
  selectFromMock.mockImplementation((table: unknown, ...rest: unknown[]) => {
    if (table === stripeConnectedAccountsTable) {
      return Promise.resolve(accountId ? [{ stripeAccountId: accountId }] : []);
    }
    return previous ? previous(table, ...rest) : Promise.resolve([]);
  });
}

describe('processFinanceStripeEvent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    transactionState.writesOutside = [];
    createScopedClientMock.mockImplementation(() => makeScopedClient());
    postLedgerEntryMock.mockImplementation(async (client: MockScopedClient) => {
      if (!client.inTransaction) transactionState.writesOutside.push('postLedgerEntry');
      return { id: 991 };
    });
    insertMock.mockResolvedValue([{ id: 1 }]);
    selectFromMock.mockImplementation((table: unknown) => {
      if (table === assessmentLineItemsTable) {
        return Promise.resolve([
          {
            id: 44,
            assessmentId: 7,
            communityId: 11,
            unitId: 88,
            amountCents: 25000,
            dueDate: '2026-01-15',
            status: 'pending',
            paidAt: null,
            paymentIntentId: null,
            lateFeeCents: 0,
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
            updatedAt: new Date('2026-01-01T00:00:00.000Z'),
          },
        ]);
      }
      return Promise.resolve([]);
    });
    updateMock.mockResolvedValue([{ id: 44 }]);
  });

  it('posts payment ledger entries and marks line items paid for payment_intent.succeeded', async () => {
    const paymentIntentRetrieve = vi.fn().mockResolvedValue({
      id: 'pi_success_1',
      metadata: {
        communityId: '11',
        lineItemId: '44',
        unitId: '88',
        userId: 'user-11',
      },
      amount_received: 25000,
      amount: 25000,
      latest_charge: 'ch_success_1',
    });
    const chargesRetrieve = vi.fn().mockResolvedValue({
      id: 'ch_success_1',
      amount: 25000,
      amount_refunded: 0,
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { retrieve: paymentIntentRetrieve },
      charges: { retrieve: chargesRetrieve },
    });

    await processFinanceStripeEvent(
      makeEvent('payment_intent.succeeded', 'evt_fin_1', { id: 'pi_success_1' }),
    );

    expect(insertMock).toHaveBeenCalledWith(
      financeStripeWebhookEventsTable,
      expect.objectContaining({
        stripeEventId: 'evt_fin_1',
        eventType: 'payment_intent.succeeded',
      }),
    );
    expect(updateMock).toHaveBeenCalledWith(
      assessmentLineItemsTable,
      expect.objectContaining({
        status: 'paid',
        paymentIntentId: 'pi_success_1',
      }),
      expect.anything(),
    );
    expect(postLedgerEntryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        entryType: 'payment',
        amountCents: -25000,
        sourceType: 'payment',
        sourceId: 'pi_success_1',
        unitId: 88,
      }),
    );
  });

  it('reads the latest charge from the connected account for a Connect payment_intent.succeeded', async () => {
    // Direct charges (F-15) live on the association's connected account, so
    // EVERY re-read the webhook performs must carry `{ stripeAccount }` — a
    // platform-account `charges.retrieve` raises `No such charge`, the handler
    // throws before the line item is marked paid, and Stripe retries forever
    // while the resident's dues never record.
    const paymentIntentRetrieve = vi.fn().mockResolvedValue({
      id: 'pi_connect_1',
      metadata: {
        communityId: '11',
        lineItemId: '44',
        unitId: '88',
        userId: 'user-11',
      },
      amount_received: 25000,
      amount: 25000,
      latest_charge: 'ch_connect_1',
    });
    const chargesRetrieve = vi.fn().mockResolvedValue({
      id: 'ch_connect_1',
      amount: 25000,
      amount_refunded: 0,
      balance_transaction: { fee: 755 },
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { retrieve: paymentIntentRetrieve },
      charges: { retrieve: chargesRetrieve },
    });

    connectCommunityTo('acct_123');
    const connectEvent = {
      ...makeEvent('payment_intent.succeeded', 'evt_fin_connect_1', { id: 'pi_connect_1' }),
      account: 'acct_123',
    } as unknown as Stripe.Event;

    await processFinanceStripeEvent(connectEvent);

    expect(chargesRetrieve).toHaveBeenCalledWith(
      'ch_connect_1',
      { expand: ['balance_transaction'] },
      { stripeAccount: 'acct_123' },
    );
    // Control: the sibling re-read already carried the account, and must keep
    // doing so. If this assertion reddens too, the whole handler is broken
    // rather than just the charge lookup.
    expect(paymentIntentRetrieve).toHaveBeenCalledWith('pi_connect_1', undefined, {
      stripeAccount: 'acct_123',
    });
    // Control: the payment still records, and the real Stripe fee off the
    // expanded balance_transaction reaches the ledger entry.
    expect(postLedgerEntryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        entryType: 'payment',
        amountCents: -25000,
        sourceId: 'pi_connect_1',
        metadata: expect.objectContaining({ stripeFeeActualCents: 755 }),
      }),
    );
  });

  it('supports payable contract metadata for payment_intent.succeeded', async () => {
    const paymentIntentRetrieve = vi.fn().mockResolvedValue({
      id: 'pi_payable_contract_1',
      metadata: {
        communityId: '11',
        payableType: 'assessment_line_item',
        payableId: '44',
        unitId: '88',
        userId: 'user-11',
      },
      amount_received: 25000,
      amount: 25000,
      latest_charge: 'ch_payable_contract_1',
    });
    const chargesRetrieve = vi.fn().mockResolvedValue({
      id: 'ch_payable_contract_1',
      amount: 25000,
      amount_refunded: 0,
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { retrieve: paymentIntentRetrieve },
      charges: { retrieve: chargesRetrieve },
    });

    await processFinanceStripeEvent(
      makeEvent('payment_intent.succeeded', 'evt_fin_payable_contract_1', { id: 'pi_payable_contract_1' }),
    );

    expect(updateMock).toHaveBeenCalledWith(
      assessmentLineItemsTable,
      expect.objectContaining({
        status: 'paid',
        paymentIntentId: 'pi_payable_contract_1',
      }),
      expect.anything(),
    );
    expect(postLedgerEntryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        metadata: expect.objectContaining({
          payableType: 'assessment_line_item',
          payableId: 44,
          lineItemId: 44,
        }),
      }),
    );
  });

  it('settles rent obligations and records rent payment rows', async () => {
    const paymentIntentRetrieve = vi.fn().mockResolvedValue({
      id: 'pi_rent_success_1',
      metadata: {
        communityId: '11',
        payableType: 'rent_obligation',
        payableId: '501',
        unitId: '88',
        userId: 'user-11',
      },
      amount_received: 160000,
      amount: 160000,
      latest_charge: 'ch_rent_success_1',
    });
    const chargesRetrieve = vi.fn().mockResolvedValue({
      id: 'ch_rent_success_1',
      amount: 160000,
      amount_refunded: 0,
    });
    selectFromMock.mockImplementationOnce((table: unknown) => {
      if (table === rentObligationsTable) {
        return Promise.resolve([{
          id: 501,
          leaseId: 42,
          communityId: 11,
          unitId: 88,
          dueDate: '2026-01-01',
          amountCents: 160000,
          status: 'pending',
          createdAt: new Date('2026-01-01'),
          updatedAt: new Date('2026-01-01'),
        }]);
      }
      return Promise.resolve([]);
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { retrieve: paymentIntentRetrieve },
      charges: { retrieve: chargesRetrieve },
    });

    await processFinanceStripeEvent(
      makeEvent('payment_intent.succeeded', 'evt_fin_rent_1', { id: 'pi_rent_success_1' }),
    );

    expect(updateMock).toHaveBeenCalledWith(
      rentObligationsTable,
      expect.objectContaining({ status: 'paid' }),
      expect.anything(),
    );
    expect(insertMock).toHaveBeenCalledWith(
      rentPaymentsTable,
      expect.objectContaining({
        leaseId: 42,
        obligationId: 501,
        unitId: 88,
        residentId: 'user-11',
        externalReference: 'pi_rent_success_1',
      }),
    );
  });

  describe('marking a violation fine paid', () => {
    // A pending $250 fine billed by line item 45. Every case pays $250, so only
    // the line-item link, never the amount, can decide which fine is paid.
    const pendingFine = {
      id: 9,
      violationId: 3,
      amountCents: 25000,
      lineItemId: 45,
      status: 'pending',
      paidAt: null,
      issuedAt: new Date('2026-01-02T00:00:00.000Z'),
    };
    const fineColumns = new Map<unknown, keyof typeof pendingFine>([
      [violationFinesTable.lineItemId, 'lineItemId'],
      [violationFinesTable.status, 'status'],
      [violationFinesTable.amountCents, 'amountCents'],
    ]);
    // Answers the fine query by evaluating its `where`, so the test sees what
    // the real lookup asks for rather than a canned answer.
    function finesMatching(where: unknown) {
      const clauses = (where as { and?: unknown[] }).and ?? [where];
      const hit = clauses.every((clause) => {
        const { column, value } = clause as { column: unknown; value: unknown };
        const field = fineColumns.get(column);
        return field !== undefined && pendingFine[field] === value;
      });
      return hit ? [pendingFine] : [];
    }

    function stubPayable(table: unknown, row: Record<string, unknown>) {
      selectFromMock.mockImplementation((selected: unknown, _cols: unknown, where: unknown) => {
        if (selected === table) return Promise.resolve([row]);
        if (selected === violationFinesTable) return Promise.resolve(finesMatching(where));
        return Promise.resolve([]);
      });
    }

    async function pay(metadata: Record<string, string>) {
      getStripeClientMock.mockReturnValue({
        paymentIntents: {
          retrieve: vi.fn().mockResolvedValue({
            id: 'pi_fine_1',
            metadata: { communityId: '11', unitId: '88', userId: 'user-11', ...metadata },
            amount_received: 25000,
            amount: 25000,
            latest_charge: 'ch_fine_1',
          }),
        },
        charges: {
          retrieve: vi.fn().mockResolvedValue({ id: 'ch_fine_1', amount: 25000, amount_refunded: 0 }),
        },
      });
      await processFinanceStripeEvent(
        makeEvent('payment_intent.succeeded', 'evt_fine_1', { id: 'pi_fine_1' }),
      );
    }

    const lineItem = (id: number, assessmentId: number | null) => ({
      id,
      assessmentId,
      communityId: 11,
      unitId: 88,
      amountCents: 25000,
      dueDate: '2026-01-15',
      status: 'pending',
      paidAt: null,
      paymentIntentId: null,
      lateFeeCents: 0,
    });

    it('marks the fine billed by the paid line item', async () => {
      stubPayable(assessmentLineItemsTable, lineItem(45, null));
      await pay({ payableType: 'assessment_line_item', payableId: '45' });

      expect(updateMock).toHaveBeenCalledWith(
        violationFinesTable,
        expect.objectContaining({ status: 'paid' }),
        expect.objectContaining({ column: violationFinesTable.id, value: 9 }),
      );
    });

    it.each([
      ['paid', 1],
      ['waived', 1],
      ['pending', 0],
    ])('a payment for a %s charge raises the Sentry warning %i time(s)', async (status, times) => {
      stubPayable(assessmentLineItemsTable, { ...lineItem(44, 7), status });
      await pay({ payableType: 'assessment_line_item', payableId: '44' });
      expect(captureMessageMock.mock.calls.filter(([m]) => m === 'finance_surplus_payment')).toHaveLength(times);
    });

    it('leaves a same-amount fine alone when an assessment is paid', async () => {
      stubPayable(assessmentLineItemsTable, lineItem(44, 7));
      await pay({ payableType: 'assessment_line_item', payableId: '44' });

      expect(updateMock).toHaveBeenCalledWith(
        assessmentLineItemsTable,
        expect.objectContaining({ status: 'paid' }),
        expect.anything(),
      );
      expect(updateMock).not.toHaveBeenCalledWith(violationFinesTable, expect.anything(), expect.anything());
    });

    it('leaves the fine alone when rent is paid, even if the ids collide', async () => {
      // Rent obligation 45 is a different table's row from line item 45.
      stubPayable(rentObligationsTable, {
        id: 45,
        leaseId: 42,
        communityId: 11,
        unitId: 88,
        dueDate: '2026-01-01',
        amountCents: 25000,
        status: 'pending',
      });
      await pay({ payableType: 'rent_obligation', payableId: '45' });

      expect(updateMock).toHaveBeenCalledWith(
        rentObligationsTable,
        expect.objectContaining({ status: 'paid' }),
        expect.anything(),
      );
      expect(updateMock).not.toHaveBeenCalledWith(violationFinesTable, expect.anything(), expect.anything());
    });
  });

  it('skips, writing nothing, an event whose finance fence already exists', async () => {
    // The fence row commits in the same transaction as the writes it guards,
    // so an existing fence means the event was fully processed. A redelivery
    // must neither throw (Stripe would retry forever) nor post the payment again.
    // Revert-check: rethrow the unique violation in runFinanceEventWrites and
    // the resolves assertion below goes red.
    insertMock.mockRejectedValueOnce(
      drizzleUniqueViolation('finance_stripe_webhook_events_event_id_unique'),
    );

    const paymentIntentRetrieve = vi.fn().mockResolvedValue({
      id: 'pi_duplicate',
      metadata: {
        communityId: '11',
        lineItemId: '44',
        unitId: '88',
        userId: 'user-11',
      },
      amount_received: 25000,
      amount: 25000,
      latest_charge: 'ch_duplicate',
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { retrieve: paymentIntentRetrieve },
      charges: {
        retrieve: vi.fn().mockResolvedValue({ id: 'ch_duplicate', amount: 25000, amount_refunded: 0 }),
      },
    });

    await expect(
      processFinanceStripeEvent(
        makeEvent('payment_intent.succeeded', 'evt_fin_dup', { id: 'pi_duplicate' }),
      ),
    ).resolves.toBeUndefined();

    expect(updateMock).not.toHaveBeenCalled();
    expect(postLedgerEntryMock).not.toHaveBeenCalled();
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it('writes the fence, the payable update and every ledger entry inside one transaction', async () => {
    // Revert-check: run the writes on a client made outside the transaction
    // (createScopedClient(communityId) instead of `tx`) and writesOutside fills.
    getStripeClientMock.mockReturnValue({
      paymentIntents: {
        retrieve: vi.fn().mockResolvedValue({
          id: 'pi_tx_1',
          metadata: {
            communityId: '11',
            lineItemId: '44',
            unitId: '88',
            userId: 'user-11',
            convenienceFeeCents: '300',
          },
          amount_received: 25300,
          amount: 25300,
          latest_charge: 'ch_tx_1',
        }),
      },
      charges: {
        retrieve: vi.fn().mockResolvedValue({ id: 'ch_tx_1', amount: 25300, amount_refunded: 0 }),
      },
    });

    await processFinanceStripeEvent(
      makeEvent('payment_intent.succeeded', 'evt_fin_tx', { id: 'pi_tx_1' }),
    );

    // Control: the writes happened at all (fence, payable, payment + fee).
    expect(insertMock).toHaveBeenCalledWith(
      financeStripeWebhookEventsTable,
      expect.objectContaining({ stripeEventId: 'evt_fin_tx' }),
    );
    expect(updateMock).toHaveBeenCalledWith(
      assessmentLineItemsTable,
      expect.objectContaining({ status: 'paid' }),
      expect.anything(),
    );
    expect(postLedgerEntryMock).toHaveBeenCalledTimes(2);
    expect(transactionState.writesOutside).toEqual([]);
  });

  it('lets a failed ledger write fail the whole event, so Stripe retries it', async () => {
    // With the fence in the same transaction, a failure rolls the fence back
    // too, and the retry processes the event from scratch.
    postLedgerEntryMock.mockRejectedValueOnce(new Error('connection reset'));
    getStripeClientMock.mockReturnValue({
      paymentIntents: {
        retrieve: vi.fn().mockResolvedValue({
          id: 'pi_fail_1',
          metadata: { communityId: '11', lineItemId: '44', unitId: '88', userId: 'user-11' },
          amount_received: 25000,
          amount: 25000,
          latest_charge: 'ch_fail_1',
        }),
      },
      charges: {
        retrieve: vi.fn().mockResolvedValue({ id: 'ch_fail_1', amount: 25000, amount_refunded: 0 }),
      },
    });

    await expect(
      processFinanceStripeEvent(
        makeEvent('payment_intent.succeeded', 'evt_fin_fail', { id: 'pi_fail_1' }),
      ),
    ).rejects.toThrow('connection reset');
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  describe('events from a connected account', () => {
    function stubIntent(id: string) {
      getStripeClientMock.mockReturnValue({
        paymentIntents: {
          retrieve: vi.fn().mockResolvedValue({
            id,
            metadata: { communityId: '11', lineItemId: '44', unitId: '88', userId: 'user-11' },
            amount_received: 25000,
            amount: 25000,
            latest_charge: `ch_${id}`,
          }),
        },
        charges: {
          retrieve: vi.fn().mockResolvedValue({ id: `ch_${id}`, amount: 25000, amount_refunded: 0 }),
        },
      });
    }

    function connectEvent(id: string, account: string): Stripe.Event {
      return {
        ...makeEvent('payment_intent.succeeded', id, { id: 'pi_spoof' }),
        account,
      } as unknown as Stripe.Event;
    }

    it('refuses a payment whose metadata names a community connected to a different account', async () => {
      // Whoever controls acct_attacker writes the metadata. It names community
      // 11, whose dues must not be marked paid by an account it never connected.
      // Revert-check: make eventAccountOwnsCommunity return true and this reddens.
      connectCommunityTo('acct_community_11');
      stubIntent('pi_spoof');

      await processFinanceStripeEvent(connectEvent('evt_spoof', 'acct_attacker'));

      expect(insertMock).not.toHaveBeenCalled();
      expect(updateMock).not.toHaveBeenCalled();
      expect(postLedgerEntryMock).not.toHaveBeenCalled();
    });

    it('refuses a connected-account payment for a community with no connected account', async () => {
      connectCommunityTo(null);
      stubIntent('pi_spoof');

      await processFinanceStripeEvent(connectEvent('evt_spoof_2', 'acct_attacker'));

      expect(updateMock).not.toHaveBeenCalled();
      expect(postLedgerEntryMock).not.toHaveBeenCalled();
    });

    it('records a payment from the account the community connected', async () => {
      // Control for the two refusals above.
      connectCommunityTo('acct_community_11');
      stubIntent('pi_ok');

      await processFinanceStripeEvent(connectEvent('evt_ok', 'acct_community_11'));

      expect(postLedgerEntryMock).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ entryType: 'payment', amountCents: -25000 }),
      );
    });
  });

  it('ignores delayed payment_intent.succeeded events when latest charge is fully refunded', async () => {
    const paymentIntentRetrieve = vi.fn().mockResolvedValue({
      id: 'pi_refunded',
      metadata: {
        communityId: '11',
        lineItemId: '44',
        unitId: '88',
        userId: 'user-11',
      },
      amount_received: 25000,
      amount: 25000,
      latest_charge: 'ch_refunded',
    });
    const chargesRetrieve = vi.fn().mockResolvedValue({
      id: 'ch_refunded',
      amount: 25000,
      amount_refunded: 25000,
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { retrieve: paymentIntentRetrieve },
      charges: { retrieve: chargesRetrieve },
    });

    await processFinanceStripeEvent(
      makeEvent('payment_intent.succeeded', 'evt_fin_reorder', { id: 'pi_refunded' }),
    );

    expect(selectFromMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
    expect(postLedgerEntryMock).not.toHaveBeenCalled();
  });

  it('processes charge.refunded by restoring line item to pending and posting refund entry', async () => {
    const paymentIntentRetrieve = vi.fn().mockResolvedValue({
      id: 'pi_refund_1',
      metadata: {
        communityId: '11',
        lineItemId: '44',
        unitId: '88',
        userId: 'user-11',
      },
    });
    const chargesRetrieve = vi.fn().mockResolvedValue({
      id: 'ch_refund_1',
      amount: 25000,
      amount_refunded: 25000,
      payment_intent: 'pi_refund_1',
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { retrieve: paymentIntentRetrieve },
      charges: { retrieve: chargesRetrieve },
    });

    await processFinanceStripeEvent(
      makeEvent('charge.refunded', 'evt_fin_refund', { id: 'ch_refund_1', amount: 25000, amount_refunded: 25000 }),
    );

    expect(updateMock).toHaveBeenCalledWith(
      assessmentLineItemsTable,
      expect.objectContaining({ status: 'pending', paidAt: null }),
      expect.anything(),
    );
    expect(postLedgerEntryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        entryType: 'refund',
        amountCents: 25000,
        sourceType: 'payment',
        sourceId: 'ch_refund_1',
      }),
    );
    expect(insertMock).not.toHaveBeenCalledWith(
      rentPaymentsTable,
      expect.anything(),
    );
  });

  it('supports payable contract metadata for charge.refunded', async () => {
    const paymentIntentRetrieve = vi.fn().mockResolvedValue({
      id: 'pi_refund_payable_1',
      metadata: {
        communityId: '11',
        payableType: 'assessment_line_item',
        payableId: '44',
        unitId: '88',
        userId: 'user-11',
      },
    });
    const chargesRetrieve = vi.fn().mockResolvedValue({
      id: 'ch_refund_payable_1',
      amount: 25000,
      amount_refunded: 25000,
      payment_intent: 'pi_refund_payable_1',
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { retrieve: paymentIntentRetrieve },
      charges: { retrieve: chargesRetrieve },
    });

    await processFinanceStripeEvent(
      makeEvent('charge.refunded', 'evt_fin_refund_payable', { id: 'ch_refund_payable_1', amount: 25000, amount_refunded: 25000 }, { amount_refunded: 0 }),
    );

    expect(postLedgerEntryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        entryType: 'refund',
        metadata: expect.objectContaining({
          payableType: 'assessment_line_item',
          payableId: 44,
          lineItemId: 44,
        }),
      }),
    );
  });

  it('reverts rent obligation status on full rent refund', async () => {
    const paymentIntentRetrieve = vi.fn().mockResolvedValue({
      id: 'pi_rent_refund_1',
      metadata: {
        communityId: '11',
        payableType: 'rent_obligation',
        payableId: '501',
        unitId: '88',
        userId: 'user-11',
      },
    });
    const chargesRetrieve = vi.fn().mockResolvedValue({
      id: 'ch_rent_refund_1',
      amount: 160000,
      amount_refunded: 160000,
      payment_intent: 'pi_rent_refund_1',
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { retrieve: paymentIntentRetrieve },
      charges: { retrieve: chargesRetrieve },
    });
    selectFromMock.mockImplementationOnce((table: unknown) => {
      if (table === rentObligationsTable) {
        return Promise.resolve([{
          id: 501,
          leaseId: 42,
          communityId: 11,
          unitId: 88,
          dueDate: '2026-01-01',
          amountCents: 160000,
          status: 'paid',
          createdAt: new Date('2026-01-01'),
          updatedAt: new Date('2026-01-01'),
        }]);
      }
      return Promise.resolve([]);
    });

    await processFinanceStripeEvent(
      makeEvent('charge.refunded', 'evt_fin_rent_refund', { id: 'ch_rent_refund_1', amount: 160000, amount_refunded: 160000 }, { amount_refunded: 0 }),
    );

    expect(updateMock).toHaveBeenCalledWith(
      rentObligationsTable,
      expect.objectContaining({ status: 'pending' }),
      expect.anything(),
    );
    expect(insertMock).toHaveBeenCalledWith(
      rentPaymentsTable,
      expect.objectContaining({
        leaseId: 42,
        obligationId: 501,
        unitId: 88,
        residentId: 'user-11',
        amountCents: -160000,
        externalReference: 'ch_rent_refund_1',
        notes: expect.stringContaining('evt_fin_rent_refund'),
      }),
    );
  });

  it('processes charge.dispute.created by posting a fee ledger entry', async () => {
    const paymentIntentRetrieve = vi.fn().mockResolvedValue({
      id: 'pi_dispute_1',
      metadata: {
        communityId: '11',
        unitId: '88',
        userId: 'user-11',
      },
    });

    const chargesRetrieve = vi.fn().mockResolvedValue({
      id: 'ch_dispute_1',
      payment_intent: 'pi_dispute_1',
    });

    const disputesRetrieve = vi.fn().mockResolvedValue({
      id: 'dp_1',
      charge: 'ch_dispute_1',
      amount: 1200,
      reason: 'fraudulent',
    });

    getStripeClientMock.mockReturnValue({
      paymentIntents: { retrieve: paymentIntentRetrieve },
      charges: { retrieve: chargesRetrieve },
      disputes: { retrieve: disputesRetrieve },
    });

    await processFinanceStripeEvent(
      makeEvent('charge.dispute.created', 'evt_fin_dispute', { id: 'dp_1' }),
    );

    expect(postLedgerEntryMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        entryType: 'fee',
        amountCents: 1200,
        sourceType: 'payment',
        sourceId: 'dp_1',
      }),
    );
  });

  describe('charge.dispute.closed', () => {
    // `charge.dispute.created` posted the disputed $12 back onto the balance
    // as a 'fee' entry sourced from the dispute id.
    const openingEntry = { id: 501, entryType: 'fee', amountCents: 1200 };

    function stubDispute(status: string, ledger: Array<Record<string, unknown>>) {
      getStripeClientMock.mockReturnValue({
        paymentIntents: {
          retrieve: vi.fn().mockResolvedValue({
            id: 'pi_dispute_1',
            metadata: { communityId: '11', unitId: '88', userId: 'user-11' },
          }),
        },
        charges: {
          retrieve: vi.fn().mockResolvedValue({ id: 'ch_dispute_1', payment_intent: 'pi_dispute_1' }),
        },
        disputes: {
          retrieve: vi.fn().mockResolvedValue({
            id: 'dp_1',
            charge: 'ch_dispute_1',
            amount: 1200,
            reason: 'fraudulent',
            status,
          }),
        },
      });
      selectFromMock.mockImplementation((table: unknown) =>
        Promise.resolve(table === ledgerEntriesTable ? ledger : []),
      );
    }

    const closed = () =>
      processFinanceStripeEvent(makeEvent('charge.dispute.closed', 'evt_dispute_closed', { id: 'dp_1' }));

    it('reverses the opening charge when the association wins', async () => {
      // Revert-check: drop the 'charge.dispute.closed' case from the dispatcher
      // and this reddens: the resident keeps a $12 debt they already paid.
      stubDispute('won', [openingEntry]);
      await closed();

      expect(postLedgerEntryMock).toHaveBeenCalledTimes(1);
      expect(postLedgerEntryMock).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          entryType: 'adjustment',
          amountCents: -1200,
          sourceType: 'payment',
          sourceId: 'dp_1',
          unitId: 88,
          metadata: expect.objectContaining({ originalEntryId: 501 }),
        }),
      );
      expect(transactionState.writesOutside).toEqual([]);
    });

    it('reverses the opening charge when a payment inquiry closes', async () => {
      stubDispute('warning_closed', [openingEntry]);
      await closed();

      expect(postLedgerEntryMock).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ entryType: 'adjustment', amountCents: -1200 }),
      );
    });

    it('leaves the opening charge standing when the association loses', async () => {
      stubDispute('lost', [openingEntry]);
      await closed();

      expect(postLedgerEntryMock).not.toHaveBeenCalled();
      expect(insertMock).not.toHaveBeenCalled();
    });

    it('does not credit a dispute whose opening was never recorded', async () => {
      // makeEvent stamps `created: 1`, far outside the retry window.
      stubDispute('won', []);
      await closed();

      expect(postLedgerEntryMock).not.toHaveBeenCalled();
    });

    it('retries a recent close that arrived before its opening, instead of fencing it', async () => {
      // Stripe does not order events. If this close were fenced as processed,
      // the later `created` would post a debt nothing ever reverses.
      // Revert-check: delete the DisputeOpeningNotYetRecorded throw and this
      // resolves instead of rejecting.
      stubDispute('won', []);
      const recent = {
        ...makeEvent('charge.dispute.closed', 'evt_dispute_closed_early', { id: 'dp_1' }),
        created: Math.floor(Date.now() / 1000) - 60,
      } as unknown as Stripe.Event;

      await expect(processFinanceStripeEvent(recent)).rejects.toBeInstanceOf(DisputeOpeningNotYetRecorded);
      expect(postLedgerEntryMock).not.toHaveBeenCalled();
    });

    it('does not reverse the same dispute twice', async () => {
      stubDispute('won', [openingEntry, { id: 502, entryType: 'adjustment', amountCents: -1200 }]);
      await closed();

      expect(postLedgerEntryMock).not.toHaveBeenCalled();
    });
  });
});

describe('payment receipt email', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createScopedClientMock.mockImplementation(() => makeScopedClient());
    insertMock.mockResolvedValue([{ id: 1 }]);
    updateMock.mockResolvedValue([{ id: 44 }]);
    postLedgerEntryMock.mockResolvedValue({ id: 991 });
    sendEmailMock.mockResolvedValue({ id: 'msg-1' });
    selectFromMock.mockImplementation((table: unknown) => {
      if (table === assessmentLineItemsTable) {
        return Promise.resolve([
          { id: 44, assessmentId: null, communityId: 11, unitId: 88, amountCents: 25000, dueDate: '2026-01-15', status: 'pending', paidAt: null, paymentIntentId: null, lateFeeCents: 0 },
        ]);
      }
      if (table === usersTable) return Promise.resolve([{ email: 'owner@example.com', fullName: 'Marisol Reyes' }]);
      if (table === communitiesTable) return Promise.resolve([{ name: 'Sunset Palms HOA' }]);
      return Promise.resolve([]);
    });
  });

  async function receiptPropsFor(charge: Record<string, unknown>, metadata: Record<string, string> = {}) {
    getStripeClientMock.mockReturnValue({
      paymentIntents: {
        retrieve: vi.fn().mockResolvedValue({
          id: 'pi_receipt_1',
          metadata: { communityId: '11', lineItemId: '44', unitId: '88', userId: 'user-11', ...metadata },
          amount_received: 25000,
          amount: 25000,
          latest_charge: 'ch_receipt_1',
        }),
      },
      charges: { retrieve: vi.fn().mockResolvedValue({ id: 'ch_receipt_1', amount: 25000, amount_refunded: 0, ...charge }) },
    });

    await processFinanceStripeEvent(makeEvent('payment_intent.succeeded', 'evt_receipt_1', { id: 'pi_receipt_1' }));
    // The confirmation email is fire-and-forget; let it settle.
    await vi.waitFor(() => expect(sendEmailMock).toHaveBeenCalledTimes(1));

    const call = sendEmailMock.mock.calls[0]![0] as { category: string; react: { props: Record<string, unknown> } };
    return { category: call.category, props: call.react.props };
  }

  it('names the card and Stripe receipt number the owner will see on their statement', async () => {
    const { category, props } = await receiptPropsFor({
      payment_method_details: { type: 'card', card: { brand: 'visa', last4: '4242' } },
      receipt_number: '1234-5678',
    });

    expect(category).toBe('transactional');
    expect(props['paymentMethod']).toBe('Visa ending in 4242');
    expect(props['confirmationNumber']).toBe('1234-5678');
  });

  it('falls back to the bank account and to the PaymentIntent id the ledger records', async () => {
    const { props } = await receiptPropsFor({
      payment_method_details: { type: 'us_bank_account', us_bank_account: { last4: '8871' } },
      receipt_number: null,
    });

    expect(props['paymentMethod']).toBe('Bank account ending in 8871');
    expect(props['confirmationNumber']).toBe('pi_receipt_1');
  });

  it('says only the method type when the charge carries no details', async () => {
    const { props } = await receiptPropsFor({}, { paymentMethod: 'card' });

    expect(props['paymentMethod']).toBe('Card');
  });
});

/**
 * Direct unit coverage for the receipt describer. The webhook tests above
 * exercise it end-to-end for the three common shapes; these pin the branches
 * no live event in the suite reaches, so a change to the fallback ladder
 * cannot pass unnoticed.
 */
describe('describePaymentForReceipt', () => {
  const INTENT_ID = 'pi_direct_1';

  it('labels a bank payment from intent metadata when the charge carries no details', () => {
    expect(describePaymentForReceipt(null, INTENT_ID, 'us_bank_account')).toEqual({
      paymentMethod: 'Bank account',
      confirmationNumber: INTENT_ID,
    });
  });

  it('says "Card" for a brand Stripe has not taught us to spell', () => {
    const details = { payment_method_details: { type: 'card', card: { brand: 'newbrand', last4: '1881' } }, receipt_number: null };
    expect(describePaymentForReceipt(details as never, INTENT_ID, null).paymentMethod).toBe('Card ending in 1881');
  });

  it('states no method at all rather than guessing one', () => {
    expect(describePaymentForReceipt(null, INTENT_ID, null)).toEqual({
      paymentMethod: undefined,
      confirmationNumber: INTENT_ID,
    });
  });

  it('treats a blank receipt number as absent and quotes the PaymentIntent id the ledger records', () => {
    const details = { payment_method_details: null, receipt_number: '   ' };
    expect(describePaymentForReceipt(details as never, INTENT_ID, 'card')).toEqual({
      paymentMethod: 'Card',
      confirmationNumber: INTENT_ID,
    });
  });
});
