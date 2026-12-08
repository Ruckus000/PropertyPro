/**
 * One charge, one payment.
 *
 * Every route by which a resident can pay the same charge twice online, run
 * against real Postgres and the in-memory Stripe in `providers/test-stripe-provider`.
 * The database is real because the interesting cases are races: two create
 * calls, or two success webhooks, meeting on one row.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { testInbox } from '@propertypro/email';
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
import { getCapturedNotifications, setInAppNoticesFailing } from './providers/test-capture-sinks';
import { StripePaymentsDouble, installTestStripe } from './providers/test-stripe-provider';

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
  let managerId: string;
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

    for (const name of ['owner', 'coowner', 'manager'] as const) {
      const id = randomUUID();
      await kit.db.insert(kit.dbModule.users).values({
        id,
        email: `${name}+${kit.runSuffix}@example.com`,
        fullName: `${name} ${kit.runSuffix}`,
        phone: null,
      });
      trackUserForCleanup(kit, id);
      if (name === 'owner') ownerId = id;
      else if (name === 'coowner') coOwnerId = id;
      else managerId = id;
    }

    await scoped().insert(kit.dbModule.userRoles, {
      userId: managerId,
      role: 'property_manager',
      isUnitOwner: false,
      displayTitle: 'Manager',
      unitId: null,
    });
    await scoped().insert(kit.dbModule.userRoles, {
      userId: ownerId,
      role: 'resident',
      isUnitOwner: true,
      displayTitle: 'Owner',
      unitId: null,
    });

    await scoped().insert(kit.dbModule.stripeConnectedAccounts, {
      stripeAccountId: account,
      onboardingComplete: true,
      chargesEnabled: true,
      payoutsEnabled: true,
    });
    finance = await import('../../src/lib/services/finance-service');
  });

  // A unit of its own per test, so no test reads another's charges.
  beforeEach(async () => {
    const [unit] = await scoped().insert(kit.dbModule.units, {
      unitNumber: `PAY-${++runNumber}-${kit.runSuffix}`,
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

    stripe = new StripePaymentsDouble(`${kit.runSuffix}_${runNumber}`, account);
    installTestStripe(stripe);
  });

  afterAll(async () => {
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

  /** Who was told that this payment needs refunding. */
  const noticesFor = (paymentIntentId: string) =>
    scoped().selectFrom<{ userId: string; title: string; body: string | null; actionUrl: string }>(
      kit.dbModule.notifications,
      {},
      eq(kit.dbModule.notifications.sourceId, paymentIntentId),
    );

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

    it('two owners opening at the same instant: only one form can take money', async () => {
      const id = await newCharge(type);
      let waiting = 0;
      let release = () => {};
      const bothHere = new Promise<void>((resolve) => { release = resolve; });
      stripe.beforeCreate = async () => {
        waiting += 1;
        if (waiting === 2) release();
        if (waiting <= 2) await bothHere;
      };
      const [a, b] = await Promise.all([openForm(type, id, ownerId), openForm(type, id, coOwnerId)]);
      tryConfirm(a.clientSecret);
      tryConfirm(b.clientSecret);
      expect(stripe.collectedCents).toBe(AMOUNT);
    });

    it('a charge paid while its form is being prepared: no form is handed out', async () => {
      const id = await newCharge(type);
      stripe.beforeCreate = async () => {
        await scoped().update(tableFor(type), { status: 'paid' }, eq(tableFor(type).id, id));
      };
      await expect(openForm(type, id)).rejects.toMatchObject({ statusCode: 422 });
      expect([...stripe.intents.values()].map((i) => i.status)).toEqual(['canceled']);
    });

    it('a charge paid while its open form is being reused: no form is handed out', async () => {
      const id = await newCharge(type);
      await openForm(type, id);
      stripe.beforeRetrieve = async () => {
        await scoped().update(tableFor(type), { status: 'paid' }, eq(tableFor(type).id, id));
      };
      await expect(openForm(type, id)).rejects.toMatchObject({ statusCode: 422 });
    });

    it('gives up with a 409 if the charge keeps changing underneath it', async () => {
      const id = await newCharge(type);
      let n = 0;
      stripe.beforeCreate = async () => {
        await scoped().update(
          tableFor(type),
          { paymentIntentId: `pi_elsewhere_${++n}` },
          eq(tableFor(type).id, id),
        );
      };
      await expect(openForm(type, id)).rejects.toMatchObject({ statusCode: 409 });
      expect([...stripe.intents.values()].every((i) => i.status === 'canceled')).toBe(true);
    });

    it.each(['retrieve', 'cancel', 'create'] as const)(
      'refuses, and hands out nothing, when Stripe does not answer a %s',
      async (method) => {
        const id = await newCharge(type);
        const first = await openForm(type, id, ownerId);
        stripe.isDown = (called) => called === method;
        await expect(openForm(type, id, coOwnerId)).rejects.toMatchObject({
          statusCode: 503,
          code: 'PAYMENT_STATUS_UNAVAILABLE',
        });
        expect([...stripe.intents.keys()]).toEqual([first.paymentIntentId]);
      },
    );

    it('control: the same payer reopening an unchanged charge gets the same form back', async () => {
      const id = await newCharge(type);
      const first = await openForm(type, id);
      const again = await openForm(type, id);
      expect(again).toEqual(first);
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

      it('tells the managers, once per payment, and nobody about the first payment', async () => {
        const { first, second } = await twoSettledPayments();
        await finance.processFinanceStripeEvent(stripe.succeededEvent(first));
        const event = stripe.succeededEvent(second);
        await finance.processFinanceStripeEvent(event);
        await finance.processFinanceStripeEvent(event);

        expect(await noticesFor(first)).toEqual([]);
        const notices = await noticesFor(second);
        expect(notices.map((n) => n.userId)).toEqual([managerId]);
        expect(notices[0]!.title).toBe('Duplicate payment: refund due');
        expect(notices[0]!.body).toContain('$250.00');
      });

      it('a notice lost after the payment was saved is sent by the redelivery', async () => {
        const { first, second } = await twoSettledPayments();
        await finance.processFinanceStripeEvent(stripe.succeededEvent(first));
        const event = stripe.succeededEvent(second);
        await finance.processFinanceStripeEvent(event);
        await scoped().hardDelete(
          kit.dbModule.notifications,
          eq(kit.dbModule.notifications.sourceId, second),
        );
        await finance.processFinanceStripeEvent(event);

        expect(await noticesFor(second)).toHaveLength(1);
      });

      it('a notice that could not be saved makes Stripe redeliver, and nothing is posted twice', async () => {
        const { id, first, second } = await twoSettledPayments();
        await finance.processFinanceStripeEvent(stripe.succeededEvent(first));
        const event = stripe.succeededEvent(second);
        setInAppNoticesFailing(true);
        await expect(finance.processFinanceStripeEvent(event)).rejects.toThrow(/notice/i);
        setInAppNoticesFailing(false);
        await finance.processFinanceStripeEvent(event);

        expect(await noticesFor(second)).toHaveLength(1);
        const payments = (await ledgerFor(type, id)).filter((e) => e.entryType === 'payment');
        expect(payments.map((e) => e.sourceId)).toEqual([first, second]);
      });

      it('each payment gets one receipt, however many events report it', async () => {
        const { first, second } = await twoSettledPayments();
        for (const intent of [first, first, second, second]) {
          await finance.processFinanceStripeEvent(stripe.succeededEvent(intent));
        }
        // Receipts are sent after the handler returns.
        const receipts = () =>
          testInbox
            .map((m) => m.react.props as { confirmationNumber: string; remainingBalance: string })
            .filter((props) => [first, second].includes(props.confirmationNumber));
        await vi.waitFor(() => expect(receipts().length).toBeGreaterThanOrEqual(2));
        await new Promise((resolve) => { setTimeout(resolve, 100); });
        expect(receipts().map((r) => r.confirmationNumber).sort()).toEqual([first, second].sort());
        // No charge was posted here, so both payments leave the unit in credit.
        expect(receipts().every((r) => r.remainingBalance.endsWith(' credit'))).toBe(true);
      });

      it('settling a charge cancels a different form still open for it', async () => {
        const id = await newCharge(type);
        const open = await openForm(type, id);
        // Opened before this guard shipped, so the row does not know it.
        const legacy = `pi_legacy_${stripe.account}_${runNumber}`;
        stripe.intents.set(legacy, { ...stripe.intent(open.paymentIntentId), id: legacy });
        stripe.settle(legacy);
        await finance.processFinanceStripeEvent(stripe.succeededEvent(legacy));

        expect((await chargeRow(type, id))['status']).toBe('paid');
        expect(tryConfirm(open.clientSecret)).toBeNull();
      });

      it('one payment under two event ids at the same instant is posted once', async () => {
        const { id, first, second } = await twoSettledPayments();
        await finance.processFinanceStripeEvent(stripe.succeededEvent(first));
        await Promise.all([
          finance.processFinanceStripeEvent(stripe.succeededEvent(second)),
          finance.processFinanceStripeEvent(stripe.succeededEvent(second)),
        ]);
        const payments = (await ledgerFor(type, id)).filter((e) => e.entryType === 'payment');
        expect(payments.map((e) => e.sourceId)).toEqual([first, second]);
      });

      it('refunds of both at the same instant reopen the charge', async () => {
        const { id, first, second } = await twoSettledPayments();
        await finance.processFinanceStripeEvent(stripe.succeededEvent(first));
        await finance.processFinanceStripeEvent(stripe.succeededEvent(second));
        await Promise.all([
          finance.processFinanceStripeEvent(stripe.refundEvent(first)),
          finance.processFinanceStripeEvent(stripe.refundEvent(second)),
        ]);
        expect((await chargeRow(type, id))['status']).toBe('pending');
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

      it('refunding the larger original in two parts keeps the charge paid by the other', async () => {
        const { id, first, second } = await twoSettledPayments();
        stripe.intent(first).amount = AMOUNT + 2_500;
        stripe.settle(first);
        await finance.processFinanceStripeEvent(stripe.succeededEvent(first));
        await finance.processFinanceStripeEvent(stripe.succeededEvent(second));
        await finance.processFinanceStripeEvent(stripe.refundEvent(first, AMOUNT + 1_000));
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
    expect(payment).toMatchObject({
      amountCents: -AMOUNT,
      metadata: { refundDue: true, surplusReason: 'charge_cancelled' },
    });
    const notices = await noticesFor(paymentIntentId);
    expect(notices.map((n) => n.title)).toEqual(['Payment for a canceled charge: refund due']);

    await finance.processFinanceStripeEvent(stripe.refundEvent(paymentIntentId));
    expect((await chargeRow('assessment_line_item', id))['status']).toBe('waived');
  });

  describe('an account Stripe enabled after the manager last looked', () => {
    const setSavedFlags = (enabled: boolean) =>
      scoped().update(
        kit.dbModule.stripeConnectedAccounts,
        { onboardingComplete: enabled, chargesEnabled: enabled },
        eq(kit.dbModule.stripeConnectedAccounts.stripeAccountId, account),
      );
    const savedFlags = async () => {
      const [row] = await scoped().selectFrom<{ onboardingComplete: boolean; chargesEnabled: boolean }>(
        kit.dbModule.stripeConnectedAccounts,
        {},
        eq(kit.dbModule.stripeConnectedAccounts.stripeAccountId, account),
      );
      return { onboardingComplete: row!.onboardingComplete, chargesEnabled: row!.chargesEnabled };
    };

    afterEach(async () => {
      await setSavedFlags(true);
    });

    it('takes the payment and saves what Stripe says', async () => {
      await setSavedFlags(false);
      const id = await newCharge('assessment_line_item');

      const form = await openForm('assessment_line_item', id);

      expect(form.totalChargeCents).toBe(AMOUNT);
      expect(stripe.calls).toContain('account');
      expect(await savedFlags()).toEqual({ onboardingComplete: true, chargesEnabled: true });
    });

    it('still refuses when Stripe has not enabled charges', async () => {
      await setSavedFlags(false);
      stripe.accountFlags = { details_submitted: true, charges_enabled: false, payouts_enabled: false };
      const id = await newCharge('assessment_line_item');

      await expect(openForm('assessment_line_item', id)).rejects.toThrow(
        'Stripe Connect onboarding is incomplete for this community',
      );
      expect(stripe.calls).not.toContain('create');
    });

    it('refuses as before, without an error, when Stripe cannot be asked', async () => {
      await setSavedFlags(false);
      stripe.isDown = (method) => method === 'account';
      const id = await newCharge('assessment_line_item');

      await expect(openForm('assessment_line_item', id)).rejects.toThrow(
        'Stripe Connect onboarding is incomplete for this community',
      );
      expect(stripe.calls).toContain('account');
      expect(stripe.calls).not.toContain('create');
    });

    it('asks Stripe nothing about the account when the saved flags are already on', async () => {
      const id = await newCharge('assessment_line_item');
      await openForm('assessment_line_item', id);
      expect(stripe.calls).not.toContain('account');
    });
  });

  describe('a bank payment the bank sends back', () => {
    const failureNotices = (userId: string, paymentIntentId: string) =>
      scoped().selectFrom<{ title: string; body: string | null; sourceId: string }>(
        kit.dbModule.notifications,
        {},
        and(
          eq(kit.dbModule.notifications.userId, userId),
          eq(kit.dbModule.notifications.sourceType, 'bank_payment_failed'),
        ),
      ).then((rows) => rows.filter((row) => row.sourceId.startsWith(`${paymentIntentId}:`)));

    /** The emails queued to the resident about failed bank payments. */
    const failureEmails = () =>
      getCapturedNotifications().filter(
        (n) => n.event.type === 'resident_notice' && n.event.topic === 'payment',
      );

    async function bounced() {
      const id = await newCharge('assessment_line_item');
      const { paymentIntentId, clientSecret } = await openForm('assessment_line_item', id);
      stripe.confirmBank(clientSecret);
      stripe.failBank(paymentIntentId);
      return { id, paymentIntentId };
    }

    it('tells the resident and the managers once, and leaves the charge open', async () => {
      const { id, paymentIntentId } = await bounced();
      const event = stripe.failedEvent(paymentIntentId);
      const before = failureEmails().length;

      await finance.processFinanceStripeEvent(event);
      await finance.processFinanceStripeEvent(event); // redelivered
      await finance.processFinanceStripeEvent(stripe.failedEvent(paymentIntentId)); // same attempt, new event

      const [resident] = await failureNotices(ownerId, paymentIntentId);
      expect(await failureNotices(ownerId, paymentIntentId)).toHaveLength(1);
      expect(resident).toMatchObject({ title: 'Your bank payment did not go through' });
      expect(resident!.body).toContain('because the account did not have enough money');
      expect(resident!.body).toContain('The charge is still open');
      const managers = await failureNotices(managerId, paymentIntentId);
      expect(managers.map((n) => n.title)).toEqual(['A bank payment did not go through']);

      // The second event for the same attempt is a new event id, so it passes the
      // fence; its notices are already there, and only its email is new.
      expect(failureEmails().length - before).toBe(2);

      expect((await chargeRow('assessment_line_item', id))['status']).toBe('pending');
      expect(await ledgerFor('assessment_line_item', id)).toEqual([]);
    });

    it('emails the resident who paid', async () => {
      const { id, paymentIntentId } = await bounced();
      const before = failureEmails().length;
      await finance.processFinanceStripeEvent(stripe.failedEvent(paymentIntentId));

      const sent = failureEmails().slice(before);
      expect(sent).toHaveLength(1);
      expect(sent[0]!.recipientFilter).toEqual({ type: 'specific_user', userId: ownerId });
      expect(sent[0]!.event).toMatchObject({
        title: 'Your bank payment did not go through',
        severity: 'warning',
        recordId: String(id),
      });
    });

    it('a second failure of the same payment is its own notice', async () => {
      const { paymentIntentId } = await bounced();
      await finance.processFinanceStripeEvent(stripe.failedEvent(paymentIntentId, { attempt: 1 }));
      await finance.processFinanceStripeEvent(stripe.failedEvent(paymentIntentId, { attempt: 2 }));

      expect(await failureNotices(ownerId, paymentIntentId)).toHaveLength(2);
    });

    it('says nothing about a declined card, which the payment form already showed', async () => {
      const { paymentIntentId } = await bounced();
      const before = failureEmails().length;
      await finance.processFinanceStripeEvent(
        stripe.failedEvent(paymentIntentId, { method: 'card', code: 'card_declined' }),
      );

      expect(await failureNotices(ownerId, paymentIntentId)).toEqual([]);
      expect(await failureNotices(managerId, paymentIntentId)).toEqual([]);
      expect(failureEmails().length).toBe(before);
    });

    it('a notice that cannot be saved retries the event, and the resident is still emailed once', async () => {
      const { paymentIntentId } = await bounced();
      const event = stripe.failedEvent(paymentIntentId);
      const before = failureEmails().length;

      setInAppNoticesFailing(true);
      try {
        await expect(finance.processFinanceStripeEvent(event)).rejects.toThrow(
          'A failed bank payment notice could not be saved',
        );
      } finally {
        setInAppNoticesFailing(false);
      }
      expect(failureEmails().length).toBe(before);

      await finance.processFinanceStripeEvent(event);
      expect(await failureNotices(ownerId, paymentIntentId)).toHaveLength(1);
      expect(failureEmails().length).toBe(before + 1);
    });

    it('says nothing when no debit was made: a failure in the form, or a bank account never verified', async () => {
      const { paymentIntentId } = await bounced();
      const before = failureEmails().length;
      await finance.processFinanceStripeEvent(
        stripe.failedEvent(paymentIntentId, { code: 'payment_method_microdeposit_verification_attempts_exceeded', charged: false }),
      );

      expect(await failureNotices(ownerId, paymentIntentId)).toEqual([]);
      expect(failureEmails().length).toBe(before);
    });

    it('says nothing when the charge was paid another way before the failure arrived', async () => {
      const { id, paymentIntentId } = await bounced();
      // The resident paid again by card; that success was recorded first.
      const again = await openForm('assessment_line_item', id);
      stripe.confirmCard(again.clientSecret);
      await finance.processFinanceStripeEvent(stripe.succeededEvent(again.paymentIntentId));
      expect((await chargeRow('assessment_line_item', id))['status']).toBe('paid');

      await finance.processFinanceStripeEvent(stripe.failedEvent(paymentIntentId));

      expect(await failureNotices(ownerId, paymentIntentId)).toEqual([]);
      expect(await failureNotices(managerId, paymentIntentId)).toEqual([]);
    });

    it('tells no one when the payer named on the payment is not a member here', async () => {
      const { paymentIntentId } = await bounced();
      stripe.intent(paymentIntentId).metadata = { ...stripe.intent(paymentIntentId).metadata, userId: coOwnerId };
      const before = failureEmails().length;
      await finance.processFinanceStripeEvent(stripe.failedEvent(paymentIntentId));

      expect(await failureNotices(coOwnerId, paymentIntentId)).toEqual([]);
      expect(await failureNotices(managerId, paymentIntentId)).toEqual([]);
      expect(failureEmails().length).toBe(before);
    });

    it('gives no reason it does not know', async () => {
      const { paymentIntentId } = await bounced();
      await finance.processFinanceStripeEvent(
        stripe.failedEvent(paymentIntentId, { code: 'some_new_code' }),
      );

      const [resident] = await failureNotices(ownerId, paymentIntentId);
      expect(resident!.body).toContain('was returned by your bank. The charge is still open');
    });
  });

  describe('a refund that arrives before its payment is recorded', () => {
    /** Paid at Stripe; its success event has not been recorded (it failed, or is late). */
    async function paidButUnrecorded() {
      const id = await newCharge('assessment_line_item');
      const { paymentIntentId, clientSecret } = await openForm('assessment_line_item', id);
      stripe.confirmCard(clientSecret);
      return { id, paymentIntentId };
    }
    const amounts = async (id: number) =>
      (await ledgerFor('assessment_line_item', id)).map((e) => [e.entryType, e.amountCents]);

    it('a full refund first: the payment is recorded with it, nothing is owed, and the charge stays open', async () => {
      const { id, paymentIntentId } = await paidButUnrecorded();

      await finance.processFinanceStripeEvent(stripe.refundEvent(paymentIntentId));
      expect(await amounts(id)).toEqual([
        ['payment', -AMOUNT],
        ['refund', AMOUNT],
      ]);
      expect((await chargeRow('assessment_line_item', id))['status']).toBe('pending');

      // The success event comes at last, and finds nothing left to record.
      await finance.processFinanceStripeEvent(stripe.succeededEvent(paymentIntentId));
      expect(await amounts(id)).toEqual([
        ['payment', -AMOUNT],
        ['refund', AMOUNT],
      ]);
      expect((await chargeRow('assessment_line_item', id))['status']).toBe('pending');

      // No receipt for money that was all given back. Receipts go out after the handler returns.
      await new Promise((resolve) => { setTimeout(resolve, 150); });
      const receipts = testInbox.filter(
        (m) => (m.react.props as { confirmationNumber?: string }).confirmationNumber === paymentIntentId,
      );
      expect(receipts).toEqual([]);
    });

    it('a partial refund first: the payment is recorded, the charge is paid, and only the refund is credited', async () => {
      const { id, paymentIntentId } = await paidButUnrecorded();

      await finance.processFinanceStripeEvent(stripe.refundEvent(paymentIntentId, 10_000));
      // Recorded by the refund itself, before any success event.
      expect(await amounts(id)).toEqual([
        ['payment', -AMOUNT],
        ['refund', 10_000],
      ]);
      expect((await chargeRow('assessment_line_item', id))['status']).toBe('paid');

      await finance.processFinanceStripeEvent(stripe.succeededEvent(paymentIntentId));
      expect(await amounts(id)).toEqual([
        ['payment', -AMOUNT],
        ['refund', 10_000],
      ]);
      expect((await chargeRow('assessment_line_item', id))['status']).toBe('paid');
    });

    it('a refund event delivered twice posts the payment and the refund once', async () => {
      const { id, paymentIntentId } = await paidButUnrecorded();
      const refund = stripe.refundEvent(paymentIntentId, 10_000);

      await finance.processFinanceStripeEvent(refund);
      await finance.processFinanceStripeEvent(refund);

      expect(await amounts(id)).toEqual([
        ['payment', -AMOUNT],
        ['refund', 10_000],
      ]);
    });
  });

  describe('a violation fine billed by the charge', () => {
    async function finedCharge(fineStatus: 'pending' | 'waived' = 'pending') {
      const id = await newCharge('assessment_line_item');
      const [violation] = await scoped().insert(kit.dbModule.violations, {
        unitId,
        category: 'noise',
        description: `Fine test ${runNumber}`,
      });
      const [fine] = await scoped().insert(kit.dbModule.violationFines, {
        violationId: readNumberField(violation!, 'id'),
        amountCents: AMOUNT,
        lineItemId: id,
        status: fineStatus,
      });
      return { id, fineId: readNumberField(fine!, 'id') };
    }
    async function fineRow(fineId: number) {
      const table = kit.dbModule.violationFines;
      const [row] = await scoped().selectFrom<{ status: string; paidAt: Date | null }>(table, {}, eq(table.id, fineId));
      return { status: row!.status, paid: row!.paidAt !== null };
    }
    async function paid(id: number) {
      const { paymentIntentId, clientSecret } = await openForm('assessment_line_item', id);
      stripe.confirmCard(clientSecret);
      await finance.processFinanceStripeEvent(stripe.succeededEvent(paymentIntentId));
      return paymentIntentId;
    }

    it('is owed again when its payment is refunded in full, and paid again if that refund fails', async () => {
      const { id, fineId } = await finedCharge();
      const paymentIntentId = await paid(id);
      expect(await fineRow(fineId)).toEqual({ status: 'paid', paid: true });

      await finance.processFinanceStripeEvent(stripe.refundEvent(paymentIntentId));
      expect((await chargeRow('assessment_line_item', id))['status']).toBe('pending');
      expect(await fineRow(fineId)).toEqual({ status: 'pending', paid: false });

      const refund = stripe.refunds[stripe.refunds.length - 1]!;
      await finance.processFinanceStripeEvent(stripe.failRefund(refund.id));
      expect((await chargeRow('assessment_line_item', id))['status']).toBe('paid');
      expect(await fineRow(fineId)).toEqual({ status: 'paid', paid: true });
    });

    it('stays paid after a partial refund, which leaves the charge paid', async () => {
      const { id, fineId } = await finedCharge();
      const paymentIntentId = await paid(id);

      await finance.processFinanceStripeEvent(stripe.refundEvent(paymentIntentId, 5_000));
      expect(await fineRow(fineId)).toEqual({ status: 'paid', paid: true });
    });

    it('a waived fine stays waived when the payment is refunded', async () => {
      const { id, fineId } = await finedCharge('waived');
      const paymentIntentId = await paid(id);

      await finance.processFinanceStripeEvent(stripe.refundEvent(paymentIntentId));
      expect((await fineRow(fineId)).status).toBe('waived');
    });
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

    const statement = await finance.withPaymentProcessing(
      communityId,
      await finance.buildUnitStatement(communityId, unitId),
    );
    const flag = (lineItemId: number) =>
      (statement.lineItems.find((li) => li.id === lineItemId && li.dueDate === '2026-01-15') as
        | { paymentProcessing?: boolean }
        | undefined)?.paymentProcessing;
    expect(flag(id)).toBe(true);
    expect(flag(other)).toBe(false);
  });

  it('when Stripe is down the statement still loads, with no row marked', async () => {
    const id = await newCharge('assessment_line_item');
    const { clientSecret } = await openForm('assessment_line_item', id);
    stripe.confirmBank(clientSecret);
    stripe.isDown = () => true;

    const statement = await finance.withPaymentProcessing(
      communityId,
      await finance.buildUnitStatement(communityId, unitId),
    );
    expect(statement.summary.totalDueCents).toBe(AMOUNT);
    expect(statement.lineItems.map((li) => li.paymentProcessing)).toEqual([false]);
  });

  it('one lookup that fails does not hide another payment that is clearing', async () => {
    const unknown = await openForm(
      'assessment_line_item',
      await newCharge('assessment_line_item'),
    );
    const clearing = await openForm(
      'assessment_line_item',
      await newCharge('assessment_line_item'),
    );
    stripe.confirmBank(clearing.clientSecret);
    stripe.isDown = (_method, id) => id === unknown.paymentIntentId;
    // The failure comes back first, as it can against the real Stripe.
    stripe.beforeRetrieve = () => new Promise((resolve) => { setTimeout(resolve, 20); });

    const statement = await finance.withPaymentProcessing(
      communityId,
      await finance.buildUnitStatement(communityId, unitId),
    );
    expect(
      Object.fromEntries(statement.lineItems.map((li) => [li.paymentIntentId, li.paymentProcessing])),
    ).toEqual({ [unknown.paymentIntentId]: false, [clearing.paymentIntentId]: true });
  });

  it('a statement with no open payment asks Stripe nothing', async () => {
    await newCharge('assessment_line_item');
    const paid = await newCharge('assessment_line_item');
    await scoped().update(
      kit.dbModule.assessmentLineItems,
      { status: 'paid', paymentIntentId: 'pi_done' },
      eq(kit.dbModule.assessmentLineItems.id, paid),
    );
    await finance.withPaymentProcessing(
      communityId,
      await finance.buildUnitStatement(communityId, unitId),
    );
    expect(stripe.calls).toEqual([]);
  });
});
