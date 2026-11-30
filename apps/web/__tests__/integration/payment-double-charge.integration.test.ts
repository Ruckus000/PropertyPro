/**
 * One charge, one payment.
 *
 * Every route by which a resident can pay the same charge twice online, run
 * against real Postgres and the in-memory Stripe in `stripe-payments-double`.
 * The database is real because the interesting cases are races: two create
 * calls, or two success webhooks, meeting on one row.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq } from '@propertypro/db/filters';
import { MULTI_TENANT_COMMUNITIES } from '../fixtures/multi-tenant-communities';
import {
  type TestKitState,
  getDescribeDb,
  initTestKit,
  readNumberField,
  requireCommunity,
  requireDatabaseUrlInCI,
  seedCommunities,
  teardownTestKit,
  trackUserForCleanup,
} from './helpers/multi-tenant-test-kit';
import { StripePaymentsDouble } from './helpers/stripe-payments-double';

const { stripeRef } = vi.hoisted(() => ({ stripeRef: { client: null as unknown } }));

vi.mock('@/lib/services/stripe-service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/services/stripe-service')>()),
  getStripeClient: () => {
    if (!stripeRef.client) throw new Error('No Stripe double installed');
    return stripeRef.client;
  },
}));

requireDatabaseUrlInCI('Payment double-charge integration tests');
const describeDb = getDescribeDb();

type FinanceService = typeof import('../../src/lib/services/finance-service');
type PayableType = 'assessment_line_item' | 'rent_obligation';

const AMOUNT = 25_000;

describeDb('one charge is paid once (db-backed integration)', () => {
  let kit: TestKitState;
  let finance: FinanceService;
  let communityId: number;
  let unitId: number;
  let leaseId: number;
  let ownerId: string;
  let coOwnerId: string;
  let account: string;
  let stripe: StripePaymentsDouble;
  let runNumber = 0;

  const scoped = () => kit.dbModule.createScopedClient(communityId);

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) return;
    kit = await initTestKit();
    await seedCommunities(
      kit,
      MULTI_TENANT_COMMUNITIES.filter((community) => community.key === 'communityA'),
    );
    communityId = requireCommunity(kit, 'communityA').id;
    account = `acct_double_${kit.runSuffix}`;

    for (const name of ['owner', 'coowner'] as const) {
      const id = randomUUID();
      await kit.db.insert(kit.dbModule.users).values({
        id,
        email: `${name}+${kit.runSuffix}@example.com`,
        fullName: `${name} ${kit.runSuffix}`,
        phone: null,
      });
      trackUserForCleanup(kit, id);
      if (name === 'owner') ownerId = id;
      else coOwnerId = id;
    }

    const [unit] = await scoped().insert(kit.dbModule.units, {
      unitNumber: `PAY-${kit.runSuffix}`,
      building: 'A',
      floor: 1,
      ownerUserId: ownerId,
    });
    unitId = readNumberField(unit!, 'id');

    const [lease] = await scoped().insert(kit.dbModule.leases, {
      unitId,
      residentId: ownerId,
      startDate: '2026-01-01',
      rentAmount: '250.00',
      status: 'active',
    });
    leaseId = readNumberField(lease!, 'id');

    await scoped().insert(kit.dbModule.stripeConnectedAccounts, {
      stripeAccountId: account,
      onboardingComplete: true,
      chargesEnabled: true,
      payoutsEnabled: true,
    });
    finance = await import('../../src/lib/services/finance-service');
  });

  beforeEach(() => {
    stripe = new StripePaymentsDouble(`${kit.runSuffix}_${++runNumber}`, account);
    stripeRef.client = stripe.client;
  });

  afterAll(async () => {
    stripeRef.client = null;
    if (kit) await teardownTestKit(kit);
  });

  async function newCharge(type: PayableType): Promise<number> {
    if (type === 'assessment_line_item') {
      const [row] = await scoped().insert(kit.dbModule.assessmentLineItems, {
        assessmentId: null,
        unitId,
        amountCents: AMOUNT,
        dueDate: '2026-01-15',
        status: 'pending',
        lateFeeCents: 0,
      });
      return readNumberField(row!, 'id');
    }
    const [row] = await scoped().insert(kit.dbModule.rentObligations, {
      leaseId,
      unitId,
      periodStart: '2026-01-01',
      periodEnd: '2026-01-31',
      dueDate: '2026-01-01',
      amountCents: AMOUNT,
      status: 'pending',
    });
    return readNumberField(row!, 'id');
  }

  /** The resident opens the payment form. */
  const openForm = (type: PayableType, id: number, actorUserId = ownerId) =>
    finance.createPaymentIntentForLineItem(communityId, {
      payableType: type,
      payableId: id,
      lineItemId: id,
      actorUserId,
      allowedUnitId: unitId,
    });

  const tableFor = (type: PayableType) =>
    type === 'assessment_line_item' ? kit.dbModule.assessmentLineItems : kit.dbModule.rentObligations;

  async function chargeRow(type: PayableType, id: number): Promise<Record<string, unknown>> {
    const table = tableFor(type);
    const [row] = await scoped().selectFrom<Record<string, unknown>>(table, {}, eq(table.id, id));
    return row!;
  }

  /** Ledger entries posted for one charge, oldest first. */
  async function ledgerFor(type: PayableType, id: number) {
    const rows = await scoped()
      .selectFrom<{
        id: number;
        entryType: string;
        amountCents: number;
        sourceId: string;
        description: string;
        metadata: Record<string, unknown>;
      }>(
        kit.dbModule.ledgerEntries,
        {},
        and(
          eq(kit.dbModule.ledgerEntries.unitId, unitId),
          eq(kit.dbModule.ledgerEntries.sourceType, 'payment'),
        ),
      )
      .orderBy(kit.dbModule.ledgerEntries.id);
    return rows.filter(
      (row) => row.metadata['payableType'] === type && row.metadata['payableId'] === id,
    );
  }

  const tryConfirm = (clientSecret: string) => {
    try {
      return stripe.confirmCard(clientSecret);
    } catch {
      return null;
    }
  };

  describe.each<PayableType>(['assessment_line_item', 'rent_obligation'])('%s', (type) => {
    it('cancel and reopen: only one of the two forms can take money', async () => {
      const id = await newCharge(type);
      const first = await openForm(type, id);
      const second = await openForm(type, id);

      tryConfirm(first.clientSecret);
      tryConfirm(second.clientSecret);

      expect(stripe.collectedCents).toBe(AMOUNT);
    });

    it('two tabs opened at the same instant: only one can take money', async () => {
      const id = await newCharge(type);
      // Hold the first two creates until both calls have passed every read.
      let waiting = 0;
      let release = () => {};
      const bothHere = new Promise<void>((resolve) => { release = resolve; });
      stripe.beforeCreate = async () => {
        waiting += 1;
        if (waiting === 2) release();
        if (waiting <= 2) await bothHere;
      };

      const [a, b] = await Promise.all([openForm(type, id), openForm(type, id)]);
      tryConfirm(a.clientSecret);
      tryConfirm(b.clientSecret);

      expect(stripe.collectedCents).toBe(AMOUNT);
    });

    it('two owners of one unit: only one form can take money, and it is the one opened last', async () => {
      const id = await newCharge(type);
      const first = await openForm(type, id, ownerId);
      const second = await openForm(type, id, coOwnerId);

      // Each payer's receipt and ledger entry come from the intent's metadata,
      // so a co-owner must not be handed the other owner's intent.
      expect(stripe.intent(second.paymentIntentId).metadata['userId']).toBe(coOwnerId);
      expect(tryConfirm(second.clientSecret)).toBe(second.paymentIntentId);
      expect(tryConfirm(first.clientSecret)).toBeNull();
      expect(stripe.collectedCents).toBe(AMOUNT);
    });

    it('refuses a second payment while a bank payment is clearing', async () => {
      const id = await newCharge(type);
      const first = await openForm(type, id);
      stripe.confirmBank(first.clientSecret);

      await expect(openForm(type, id)).rejects.toMatchObject({ statusCode: 409 });
      await expect(openForm(type, id, coOwnerId)).rejects.toMatchObject({ statusCode: 409 });
      expect(stripe.intents.size).toBe(1);
      expect(stripe.intent(first.paymentIntentId).status).toBe('processing');
    });

    it('refuses a second payment when the first went through but its webhook has not arrived', async () => {
      const id = await newCharge(type);
      const first = await openForm(type, id);
      stripe.confirmCard(first.clientSecret);

      await expect(openForm(type, id)).rejects.toMatchObject({ statusCode: 409 });
      expect(stripe.intents.size).toBe(1);
    });

    it('refuses when the first form is submitted while the second is being opened', async () => {
      const id = await newCharge(type);
      const first = await openForm(type, id, ownerId);
      stripe.beforeCancel = (intentId) => {
        stripe.beforeCancel = () => {};
        stripe.settle(intentId);
      };

      await expect(openForm(type, id, coOwnerId)).rejects.toMatchObject({ statusCode: 409 });
      expect(stripe.intent(first.paymentIntentId).status).toBe('succeeded');
      expect(stripe.collectedCents).toBe(AMOUNT);
    });

    it('control: a bank payment that failed can be tried again', async () => {
      const id = await newCharge(type);
      const first = await openForm(type, id);
      stripe.confirmBank(first.clientSecret);
      stripe.failBank(first.paymentIntentId);

      const retry = await openForm(type, id);
      expect(tryConfirm(retry.clientSecret)).toBe(retry.paymentIntentId);
      expect(stripe.collectedCents).toBe(AMOUNT);
    });

    it('control: a fully refunded charge can be paid again', async () => {
      const id = await newCharge(type);
      const first = await openForm(type, id);
      stripe.confirmCard(first.clientSecret);
      await finance.processFinanceStripeEvent(stripe.succeededEvent(first.paymentIntentId));
      expect((await chargeRow(type, id))['status']).toBe('paid');
      await finance.processFinanceStripeEvent(stripe.refundEvent(first.paymentIntentId));
      expect((await chargeRow(type, id))['status']).toBe('pending');

      const again = await openForm(type, id);
      expect(tryConfirm(again.clientSecret)).toBe(again.paymentIntentId);
      expect(stripe.collectedCents).toBe(AMOUNT);
    });

    describe('a second payment that got through anyway', () => {
      /**
       * Two settled intents for one charge. The second is built directly on the
       * double, standing in for a form opened before this guard shipped.
       */
      async function twoSettledPayments() {
        const id = await newCharge(type);
        const first = (await openForm(type, id)).paymentIntentId;
        const source = stripe.intent(first);
        const second = `pi_legacy_${stripe.account}_${runNumber}`;
        stripe.intents.set(second, {
          ...source,
          id: second,
          client_secret: `${second}_secret`,
          metadata: { ...source.metadata, userId: coOwnerId },
        });
        stripe.settle(first);
        stripe.settle(second);
        return { id, first, second };
      }

      it('is recorded in full, flagged for refund, and leaves the paid charge alone', async () => {
        const { id, first, second } = await twoSettledPayments();
        await finance.processFinanceStripeEvent(stripe.succeededEvent(first));
        const before = await chargeRow(type, id);
        await finance.processFinanceStripeEvent(stripe.succeededEvent(second));
        const after = await chargeRow(type, id);

        const payments = (await ledgerFor(type, id)).filter((e) => e.entryType === 'payment');
        expect(payments.map((e) => [e.sourceId, e.amountCents])).toEqual([
          [first, -AMOUNT],
          [second, -AMOUNT],
        ]);
        expect(payments[0]!.metadata['refundDue']).toBeUndefined();
        expect(payments[1]!.metadata['refundDue']).toBe(true);
        expect(payments[1]!.description).toMatch(/refund/i);

        expect(after['status']).toBe('paid');
        expect(after['updatedAt']).toEqual(before['updatedAt']);
      });

      it('two success webhooks at the same instant: exactly one is flagged', async () => {
        const { id, first, second } = await twoSettledPayments();
        await Promise.all([
          finance.processFinanceStripeEvent(stripe.succeededEvent(first)),
          finance.processFinanceStripeEvent(stripe.succeededEvent(second)),
        ]);
        const payments = (await ledgerFor(type, id)).filter((e) => e.entryType === 'payment');
        expect(payments).toHaveLength(2);
        expect(payments.filter((e) => e.metadata['refundDue'] === true)).toHaveLength(1);
      });

      it('refunding the duplicate keeps the charge paid', async () => {
        const { id, first, second } = await twoSettledPayments();
        await finance.processFinanceStripeEvent(stripe.succeededEvent(first));
        await finance.processFinanceStripeEvent(stripe.succeededEvent(second));
        await finance.processFinanceStripeEvent(stripe.refundEvent(second));

        expect((await chargeRow(type, id))['status']).toBe('paid');
        const net = (await ledgerFor(type, id)).reduce((sum, e) => sum + e.amountCents, 0);
        expect(net).toBe(-AMOUNT);
      });

      it('refunding the original instead also keeps the charge paid', async () => {
        const { id, first, second } = await twoSettledPayments();
        await finance.processFinanceStripeEvent(stripe.succeededEvent(first));
        await finance.processFinanceStripeEvent(stripe.succeededEvent(second));
        await finance.processFinanceStripeEvent(stripe.refundEvent(first));

        expect((await chargeRow(type, id))['status']).toBe('paid');
      });

      it('control: refunding both reopens the charge', async () => {
        const { id, first, second } = await twoSettledPayments();
        await finance.processFinanceStripeEvent(stripe.succeededEvent(first));
        await finance.processFinanceStripeEvent(stripe.succeededEvent(second));
        await finance.processFinanceStripeEvent(stripe.refundEvent(second));
        await finance.processFinanceStripeEvent(stripe.refundEvent(first));

        expect((await chargeRow(type, id))['status']).toBe('pending');
        const net = (await ledgerFor(type, id)).reduce((sum, e) => sum + e.amountCents, 0);
        expect(net).toBe(0);
      });

      it('the same payment under a second event id is not posted twice', async () => {
        const id = await newCharge(type);
        const { paymentIntentId, clientSecret } = await openForm(type, id);
        stripe.confirmCard(clientSecret);
        await finance.processFinanceStripeEvent(stripe.succeededEvent(paymentIntentId));
        await finance.processFinanceStripeEvent(stripe.succeededEvent(paymentIntentId));

        const payments = (await ledgerFor(type, id)).filter((e) => e.entryType === 'payment');
        expect(payments).toHaveLength(1);
      });
    });
  });

  it('a payment for a charge the association cancelled is recorded and flagged, and stays cancelled', async () => {
    const id = await newCharge('assessment_line_item');
    const { paymentIntentId, clientSecret } = await openForm('assessment_line_item', id);
    stripe.confirmBank(clientSecret);
    await scoped().update(
      kit.dbModule.assessmentLineItems,
      { status: 'waived' },
      eq(kit.dbModule.assessmentLineItems.id, id),
    );
    stripe.settle(paymentIntentId);
    await finance.processFinanceStripeEvent(stripe.succeededEvent(paymentIntentId));

    expect((await chargeRow('assessment_line_item', id))['status']).toBe('waived');
    const [payment] = await ledgerFor('assessment_line_item', id);
    expect(payment).toMatchObject({ amountCents: -AMOUNT, metadata: { refundDue: true } });
  });

  it('a late fee added after the form was opened: the old, smaller form can no longer be paid', async () => {
    const id = await newCharge('assessment_line_item');
    const old = await openForm('assessment_line_item', id);
    await scoped().update(
      kit.dbModule.assessmentLineItems,
      { status: 'overdue', lateFeeCents: 2_500 },
      eq(kit.dbModule.assessmentLineItems.id, id),
    );
    const current = await openForm('assessment_line_item', id);

    expect(current.totalChargeCents).toBe(AMOUNT + 2_500);
    expect(tryConfirm(old.clientSecret)).toBeNull();
    expect(tryConfirm(current.clientSecret)).toBe(current.paymentIntentId);
  });

  it('the resident statement marks a charge whose bank payment is clearing', async () => {
    const id = await newCharge('assessment_line_item');
    const other = await newCharge('assessment_line_item');
    const { clientSecret } = await openForm('assessment_line_item', id);
    stripe.confirmBank(clientSecret);

    const statement = await finance.buildUnitStatement(communityId, unitId);
    const flag = (lineItemId: number) =>
      (statement.lineItems.find((li) => li.id === lineItemId && li.dueDate === '2026-01-15') as
        | { paymentProcessing?: boolean }
        | undefined)?.paymentProcessing;
    expect(flag(id)).toBe(true);
    expect(flag(other)).toBe(false);
  });
});
