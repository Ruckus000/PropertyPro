/**
 * Refunding a payment that paid for nothing: by a manager, or by the
 * community's automatic rule.
 *
 * Real Postgres and the in-memory Stripe. What matters here is money leaving an
 * association's account, so the interesting cases are the ones where it must
 * not, must leave once, or was said to have left and had not.
 */
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, desc, eq, sql } from '@propertypro/db/filters';
import { MULTI_TENANT_COMMUNITIES } from '../fixtures/multi-tenant-communities';
import {
  type TestKitState,
  apiUrl,
  getDescribeDb,
  initTestKit,
  jsonRequest,
  readNumberField,
  requireCommunity,
  requireDatabaseUrlInCI,
  seedCommunities,
  setActorById,
  teardownTestKit,
  trackUserForCleanup,
} from './helpers/multi-tenant-test-kit';
import { setInAppNoticesFailing } from './providers/test-capture-sinks';
import { StripePaymentsDouble, installTestStripe } from './providers/test-stripe-provider';

requireDatabaseUrlInCI('Surplus refund integration tests');
const describeDb = getDescribeDb();

type FinanceService = typeof import('../../src/lib/services/finance-service');
type SurplusService = typeof import('../../src/lib/services/surplus-payment-service');
type SettingsService = typeof import('../../src/lib/services/community-settings-service');
type PayableType = 'assessment_line_item' | 'rent_obligation';

const AMOUNT = 25_000;

describeDb('refunding a surplus payment (db-backed integration)', () => {
  let kit: TestKitState;
  let finance: FinanceService;
  let surplus: SurplusService;
  let settings: SettingsService;
  let communityId: number;
  let otherCommunityId: number;
  let unitId: number;
  let leaseId: number;
  const users = { owner: '', manager: '', root: '', outsider: '' };
  let account: string;
  let stripe: StripePaymentsDouble;
  let runNumber = 0;

  const scoped = () => kit.dbModule.createScopedClient(communityId);

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) return;
    kit = await initTestKit();
    await seedCommunities(
      kit,
      MULTI_TENANT_COMMUNITIES.filter((c) => c.key === 'communityA' || c.key === 'communityB'),
    );
    communityId = requireCommunity(kit, 'communityA').id;
    otherCommunityId = requireCommunity(kit, 'communityB').id;
    account = `acct_surplus_${kit.runSuffix}`;

    for (const name of ['owner', 'manager', 'root', 'outsider'] as const) {
      users[name] = randomUUID();
      await kit.db.insert(kit.dbModule.users).values({
        id: users[name],
        email: `surplus-${name}+${kit.runSuffix}@example.com`,
        fullName: `${name} ${kit.runSuffix}`,
        phone: null,
      });
      trackUserForCleanup(kit, users[name]);
    }
    const addRole = (cid: number, userId: string, role: 'resident' | 'property_manager' | 'root_manager') =>
      kit.dbModule.createScopedClient(cid).insert(kit.dbModule.userRoles, {
        userId,
        role,
        isUnitOwner: role === 'resident',
        displayTitle: role,
        unitId: null,
      });
    await addRole(communityId, users.owner, 'resident');
    await addRole(communityId, users.manager, 'property_manager');
    await addRole(communityId, users.root, 'root_manager');
    await addRole(otherCommunityId, users.outsider, 'root_manager');

    await scoped().insert(kit.dbModule.stripeConnectedAccounts, {
      stripeAccountId: account,
      onboardingComplete: true,
      chargesEnabled: true,
      payoutsEnabled: true,
    });
    finance = await import('../../src/lib/services/finance-service');
    surplus = await import('../../src/lib/services/surplus-payment-service');
    settings = await import('../../src/lib/services/community-settings-service');
  });

  beforeEach(async () => {
    const [unit] = await scoped().insert(kit.dbModule.units, {
      unitNumber: `SUR-${++runNumber}-${kit.runSuffix}`,
      building: 'A',
      floor: 1,
      ownerUserId: users.owner,
    });
    unitId = readNumberField(unit!, 'id');
    const [lease] = await scoped().insert(kit.dbModule.leases, {
      unitId,
      residentId: users.owner,
      startDate: '2026-01-01',
      rentAmount: '250.00',
      status: 'active',
    });
    leaseId = readNumberField(lease!, 'id');
    stripe = new StripePaymentsDouble(`${kit.runSuffix}_s${runNumber}`, account);
    installTestStripe(stripe);
    await setRule(false);
    setActorById(kit, users.manager);
  });

  afterAll(async () => {
    if (kit) await teardownTestKit(kit);
  });

  // ── The world ────────────────────────────────────────────────────────────

  const setRule = (enabled: boolean) => surplus.setAutomaticRefunds(communityId, enabled);

  async function newCharge(type: PayableType = 'assessment_line_item'): Promise<number> {
    const [row] =
      type === 'assessment_line_item'
        ? await scoped().insert(kit.dbModule.assessmentLineItems, {
            assessmentId: null,
            unitId,
            amountCents: AMOUNT,
            dueDate: '2026-01-15',
            status: 'pending',
            lateFeeCents: 0,
          })
        : await scoped().insert(kit.dbModule.rentObligations, {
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

  const succeed = (intentId: string) =>
    finance.processFinanceStripeEvent(stripe.succeededEvent(intentId));

  /** A charge paid once, plus settled payments that slipped past the guard. */
  async function paidCharge(type: PayableType = 'assessment_line_item', extra = 1) {
    const id = await newCharge(type);
    const form = await finance.createPaymentIntentForLineItem(communityId, {
      payableType: type,
      payableId: id,
      lineItemId: id,
      actorUserId: users.owner,
      allowedUnitId: unitId,
    });
    const first = form.paymentIntentId;
    const extras = Array.from({ length: extra }, (_, n) => {
      const intentId = `pi_extra${n}_${type}_${id}_${kit.runSuffix}`;
      stripe.intents.set(intentId, { ...stripe.intent(first), id: intentId });
      return intentId;
    });
    for (const intentId of [first, ...extras]) stripe.settle(intentId);
    await succeed(first);
    return { id, first, extras };
  }

  /** One charge, two payments, both recorded: the ordinary case. */
  async function duplicate(type: PayableType = 'assessment_line_item') {
    const { id, first, extras } = await paidCharge(type);
    await succeed(extras[0]!);
    return { id, first, second: extras[0]!, row: await rowFor(extras[0]!) };
  }

  /** A payment for a charge the association had cancelled. */
  async function cancelledChargePayment() {
    const id = await newCharge();
    const form = await finance.createPaymentIntentForLineItem(communityId, {
      payableType: 'assessment_line_item',
      payableId: id,
      lineItemId: id,
      actorUserId: users.owner,
      allowedUnitId: unitId,
    });
    stripe.settle(form.paymentIntentId);
    const table = kit.dbModule.assessmentLineItems;
    await scoped().update(table, { status: 'waived' }, eq(table.id, id));
    await succeed(form.paymentIntentId);
    return { id, intentId: form.paymentIntentId, row: await rowFor(form.paymentIntentId) };
  }

  async function rowFor(intentId: string) {
    const table = kit.dbModule.surplusPayments;
    const rows = await scoped().selectFrom<typeof table.$inferSelect & Record<string, unknown>>(
      table,
      {},
      eq(table.paymentIntentId, intentId),
    );
    return rows[0]!;
  }

  async function chargeStatus(type: PayableType, id: number) {
    const table =
      type === 'assessment_line_item' ? kit.dbModule.assessmentLineItems : kit.dbModule.rentObligations;
    const [row] = await scoped().selectFrom<{ status: string }>(table, {}, eq(table.id, id));
    return row!.status;
  }

  /** What the unit's payments come to on the ledger: money held for this unit, as a negative. */
  async function ledgerTotal() {
    const table = kit.dbModule.ledgerEntries;
    const rows = await scoped().selectFrom<{ amountCents: number }>(
      table,
      {},
      and(eq(table.unitId, unitId), eq(table.sourceType, 'payment')),
    );
    return rows.reduce((sum, r) => sum + r.amountCents, 0);
  }

  const noticesFor = (sourceType: string, sourceId?: string) =>
    scoped().selectFrom<{ userId: string; title: string; body: string | null; actionUrl: string; sourceId: string }>(
      kit.dbModule.notifications,
      {},
      and(
        eq(kit.dbModule.notifications.sourceType, sourceType),
        ...(sourceId ? [eq(kit.dbModule.notifications.sourceId, sourceId)] : []),
      ),
    );

  const auditFor = (rowId: number) =>
    scoped()
      .selectFrom<{ userId: string | null; newValues: Record<string, unknown>; metadata: unknown }>(
        kit.dbModule.complianceAuditLog,
        {},
        and(
          eq(kit.dbModule.complianceAuditLog.resourceType, 'surplus_payment'),
          eq(kit.dbModule.complianceAuditLog.resourceId, String(rowId)),
        ),
      )
      .orderBy(desc(kit.dbModule.complianceAuditLog.id));

  const refundByManager = (rowId: number) =>
    surplus.requestSurplusRefund(communityId, rowId, { actorUserId: users.manager, requestId: null });

  /** "Check with Stripe": reads, and must never send anything. */
  const checkByManager = (rowId: number) => surplus.checkSurplusRefund(communityId, rowId);

  /** Move a request's clock back, so it is no longer "just asked". */
  const age = (rowId: number, minutes: number) =>
    scoped().update(
      kit.dbModule.surplusPayments,
      { requestedAt: new Date(Date.now() - minutes * 60_000) },
      eq(kit.dbModule.surplusPayments.id, rowId),
    );

  // ── Recording ────────────────────────────────────────────────────────────

  describe.each<PayableType>(['assessment_line_item', 'rent_obligation'])('%s', (type) => {
    it('a second payment gets a row a manager can act on; the first does not', async () => {
      const { first, second, row } = await duplicate(type);
      expect(await rowFor(first)).toBeUndefined();
      expect(row).toMatchObject({
        unitId,
        payableType: type,
        paymentIntentId: second,
        stripeAccountId: account,
        payerUserId: users.owner,
        amountCents: AMOUNT,
        refundedCents: 0,
        reason: 'duplicate',
        status: 'open',
        autoRefund: false,
        attempt: 0,
      });
    });

    it('a manager refunds it: once, in full, from the association, with our fee given back', async () => {
      const { id, first, second, row } = await duplicate(type);
      stripe.chargeOf(second).application_fee_amount = 755;
      const result = await refundByManager(row.id);

      expect(result.status).toBe('refunded');
      expect(stripe.refundRequests).toHaveLength(1);
      expect(stripe.refundRequests[0]!.params).toMatchObject({
        payment_intent: second,
        refund_application_fee: true,
        reason: 'duplicate',
      });
      expect(stripe.refundRequests[0]!.params).not.toHaveProperty('amount');
      expect(stripe.chargeOf(second).amount_refunded).toBe(AMOUNT);
      expect(stripe.chargeOf(first).amount_refunded).toBe(0);

      await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(stripe.refunds[0]!.id));
      expect(await rowFor(second)).toMatchObject({
        status: 'refunded',
        refundedCents: AMOUNT,
        stripeRefundId: stripe.refunds[0]!.id,
        requestedByUserId: users.manager,
      });
      expect(await chargeStatus(type, id)).toBe('paid');
      expect(await ledgerTotal()).toBe(-AMOUNT);
    });

    it('the bank sends the refund back: the row says so, and the ledger has the money again', async () => {
      const { id, second, row } = await duplicate(type);
      await refundByManager(row.id);
      const refund = stripe.refunds[0]!;
      await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(refund.id));
      const failed = stripe.failRefund(refund.id);
      await finance.processFinanceStripeEvent(failed);
      await finance.processFinanceStripeEvent(failed);

      expect(await rowFor(second)).toMatchObject({
        status: 'failed',
        refundedCents: 0,
        failureReason: 'expired_or_canceled_card',
      });
      expect(await ledgerTotal()).toBe(-2 * AMOUNT);
      expect(await chargeStatus(type, id)).toBe('paid');
      if (type === 'rent_obligation') {
        const table = kit.dbModule.rentPayments;
        const paid = await scoped().selectFrom<{ amountCents: number }>(table, {}, eq(table.obligationId, id));
        expect(paid.reduce((sum, p) => sum + p.amountCents, 0)).toBe(2 * AMOUNT);
      }
    });
  });

  it('a payment on a cancelled charge gets a row too', async () => {
    const { row } = await cancelledChargePayment();
    expect(row).toMatchObject({ reason: 'charge_cancelled', status: 'open', autoRefund: false });
  });

  it('two success events for one payment make one row', async () => {
    const { extras } = await paidCharge();
    await succeed(extras[0]!);
    await succeed(extras[0]!);
    const table = kit.dbModule.surplusPayments;
    const rows = await scoped().selectFrom(table, {}, eq(table.paymentIntentId, extras[0]!));
    expect(rows).toHaveLength(1);
  });

  // ── Never refund the payment that stands ─────────────────────────────────

  it('refuses when the other payment was refunded and we know it', async () => {
    const { first, second, row } = await duplicate();
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    await expect(refundByManager(row.id)).rejects.toMatchObject({ statusCode: 409 });
    expect(stripe.chargeOf(second).amount_refunded).toBe(0);
    expect(await rowFor(second)).toMatchObject({ status: 'open', attempt: 0 });
  });

  it('refuses when the other payment was refunded in Stripe and its event has not arrived', async () => {
    const { first, second, row } = await duplicate();
    stripe.refundEvent(first);
    await expect(refundByManager(row.id)).rejects.toMatchObject({ statusCode: 409 });
    expect(stripe.chargeOf(second).amount_refunded).toBe(0);
  });

  it('refuses when the other payment was refunded in part', async () => {
    const { first, second, row } = await duplicate();
    stripe.refundEvent(first, 1_000);
    await expect(refundByManager(row.id)).rejects.toMatchObject({ statusCode: 409 });
    expect(stripe.chargeOf(second).amount_refunded).toBe(0);
  });

  it('refuses when the other payment is being disputed', async () => {
    const { first, second, row } = await duplicate();
    stripe.disputeEvent(first);
    await expect(refundByManager(row.id)).rejects.toMatchObject({ statusCode: 409 });
    expect(stripe.chargeOf(second).amount_refunded).toBe(0);
  });

  it('refuses when a dispute took the other payment back on our ledger, whatever Stripe shows', async () => {
    const { first, second, row } = await duplicate();
    await finance.processFinanceStripeEvent(stripe.disputeEvent(first));
    stripe.chargeOf(first).disputed = false;
    await expect(refundByManager(row.id)).rejects.toMatchObject({ statusCode: 409 });
    expect(stripe.chargeOf(second).amount_refunded).toBe(0);
  });

  it('refuses when this payment is itself being disputed: the bank may already be returning it', async () => {
    const { second, row } = await duplicate();
    stripe.chargeOf(second).disputed = true;
    await expect(refundByManager(row.id)).rejects.toMatchObject({ statusCode: 409 });
    expect(stripe.refundRequests).toEqual([]);
  });

  it('three payments: two of them can be refunded, never the third', async () => {
    const { id, first, extras } = await paidCharge('assessment_line_item', 2);
    for (const intentId of extras) await succeed(intentId);
    const rows = await Promise.all(extras.map(rowFor));
    await refundByManager(rows[0]!.id);
    await refundByManager(rows[1]!.id);
    expect(stripe.chargeOf(first).amount_refunded).toBe(0);
    expect(await chargeStatus('assessment_line_item', id)).toBe('paid');
  });

  it('the original is gone and two extras are refunded at the same instant: one must stay', async () => {
    const { first, extras } = await paidCharge('assessment_line_item', 2);
    for (const intentId of extras) await succeed(intentId);
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    const rows = await Promise.all(extras.map(rowFor));

    // Neither goes on to check the other's payment until both have read their own.
    let reads = 0;
    let release = () => {};
    const bothRead = new Promise<void>((resolve) => { release = resolve; });
    stripe.beforeRetrieve = async () => {
      reads += 1;
      if (reads === 2) release();
      if (reads <= 2) await bothRead;
    };
    await Promise.allSettled(rows.map((row) => refundByManager(row!.id)));
    const kept = extras.filter((i) => stripe.chargeOf(i).amount_refunded === 0);
    expect(kept).toHaveLength(1);
  });

  it('a claim waits for the charge, so it sees what another transaction did to it', async () => {
    const { id, first, second, row } = await duplicate();
    const table = kit.dbModule.ledgerEntries;
    let other: Promise<unknown> = Promise.resolve();
    // After the last Stripe read and before the claim, another transaction takes the charge.
    stripe.beforeRetrieve = async (intentId) => {
      if (intentId !== first) return;
      stripe.beforeRetrieve = async () => {};
      await new Promise<void>((locked) => {
        other = kit.db.transaction(async (tx) => {
          await tx.execute(sql`select 1 from assessment_line_items where id = ${id} for update`);
          locked();
          await new Promise((resolve) => { setTimeout(resolve, 400); });
          // The original is refunded under that lock, as charge.refunded does it.
          await tx.execute(sql`
            insert into ${table} (community_id, entry_type, amount_cents, description, source_type, source_id, unit_id, metadata)
            values (${communityId}, 'refund', ${AMOUNT}, 'raced', 'payment', ${`ch_${first}`}, ${unitId},
              ${JSON.stringify({ payableType: row.payableType, payableId: row.payableId, stripePaymentIntentId: first })}::jsonb)`);
        });
      });
    };
    await expect(refundByManager(row.id)).rejects.toMatchObject({ statusCode: 409 });
    await other;
    expect(stripe.chargeOf(second).amount_refunded).toBe(0);
  });

  it('the original is refunded between the check and the claim: refuses', async () => {
    const { first, second, row } = await duplicate();
    // Posted straight to the ledger: Stripe's answer was read a moment before.
    stripe.beforeRetrieve = async (id) => {
      if (id !== first) return;
      stripe.beforeRetrieve = async () => {};
      await kit.dbModule.postLedgerEntry(scoped(), {
        entryType: 'refund',
        amountCents: AMOUNT,
        description: 'raced',
        sourceType: 'payment',
        sourceId: stripe.chargeOf(first).id,
        unitId,
        userId: users.owner,
        metadata: { payableType: row.payableType, payableId: row.payableId, stripePaymentIntentId: first },
        createdByUserId: users.owner,
      });
    };
    await expect(refundByManager(row.id)).rejects.toMatchObject({ statusCode: 409 });
    expect(stripe.chargeOf(second).amount_refunded).toBe(0);
  });

  it('a cancelled charge needs no other payment to be refunded', async () => {
    const { intentId, row } = await cancelledChargePayment();
    expect((await refundByManager(row.id)).status).toBe('refunded');
    expect(stripe.chargeOf(intentId).amount_refunded).toBe(AMOUNT);
    expect(stripe.refundRequests[0]!.params).not.toMatchObject({ reason: 'duplicate' });
  });

  // ── One refund ───────────────────────────────────────────────────────────

  it('two managers click at the same instant: one refund', async () => {
    const { second, row } = await duplicate();
    const results = await Promise.allSettled([refundByManager(row.id), refundByManager(row.id)]);
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
    // Not just one refund: one request. Stripe refusing the second is not our doing.
    expect(stripe.refundRequests).toHaveLength(1);
    expect(stripe.chargeOf(second).amount_refunded).toBe(AMOUNT);
  });

  it('every request carries an idempotency key of its own attempt', async () => {
    const { row, second } = await duplicate();
    stripe.refuseRefund = { code: 'insufficient_funds', message: 'Insufficient funds' };
    await refundByManager(row.id);
    stripe.refuseRefund = null;
    await refundByManager(row.id);
    const keys = stripe.refundRequests.map((r) => r.key);
    expect(keys).toEqual([`surplus-refund-${second}-1`, `surplus-refund-${second}-2`]);
  });

  it('refunding one that is already refunded asks Stripe for nothing', async () => {
    const { row } = await duplicate();
    await refundByManager(row.id);
    stripe.calls.length = 0;
    expect((await refundByManager(row.id)).status).toBe('refunded');
    expect(stripe.calls).not.toContain('refund');
  });

  it('a click while the rule is already refunding it: one refund', async () => {
    await setRule(true);
    const { extras } = await paidCharge();
    let clicked = false;
    let click: Promise<unknown> = Promise.resolve();
    stripe.beforeRefund = async () => {
      if (clicked) return;
      clicked = true;
      const row = await rowFor(extras[0]!);
      click = refundByManager(row.id);
      await click.catch(() => {});
    };
    await succeed(extras[0]!);
    await click.catch(() => {});
    expect(clicked).toBe(true);
    expect(stripe.refundRequests).toHaveLength(1);
  });

  it('already refunded from the Stripe dashboard, event not here yet: recorded, not refunded again', async () => {
    const { second, row } = await duplicate();
    stripe.refundEvent(second);
    expect((await refundByManager(row.id)).status).toBe('refunded');
    expect(stripe.refundRequests).toEqual([]);
  });

  it('refunded from the Stripe dashboard: the event closes the row', async () => {
    const { second } = await duplicate();
    await finance.processFinanceStripeEvent(stripe.refundEvent(second));
    expect(await rowFor(second)).toMatchObject({ status: 'refunded', refundedCents: AMOUNT, attempt: 0 });
  });

  it('refunded in part from the dashboard: still open, and the rest can be refunded', async () => {
    const { second, row } = await duplicate();
    await finance.processFinanceStripeEvent(stripe.refundEvent(second, 10_000));
    expect(await rowFor(second)).toMatchObject({ status: 'open', refundedCents: 10_000 });
    expect((await refundByManager(row.id)).status).toBe('refunded');
    expect(stripe.chargeOf(second).amount_refunded).toBe(AMOUNT);
  });

  it('a charge with no application fee does not ask for one back', async () => {
    const { second, row } = await duplicate();
    stripe.chargeOf(second).application_fee_amount = null;
    expect((await refundByManager(row.id)).status).toBe('refunded');
  });

  it('the community connected another account since: the refund still comes from the one that took the money', async () => {
    const { row } = await duplicate();
    const table = kit.dbModule.stripeConnectedAccounts;
    await scoped().update(table, { stripeAccountId: `acct_new_${kit.runSuffix}` }, eq(table.communityId, communityId));
    try {
      expect((await refundByManager(row.id)).status).toBe('refunded');
    } finally {
      await scoped().update(table, { stripeAccountId: account }, eq(table.communityId, communityId));
    }
  });

  // ── Never show done early ────────────────────────────────────────────────

  it('a bank refund is pending until Stripe says otherwise', async () => {
    stripe.refundStatus = 'pending';
    const { second, row } = await duplicate();
    expect((await refundByManager(row.id)).status).toBe('pending');
    await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(stripe.refunds[0]!.id));
    expect((await rowFor(second)).status).toBe('pending');
    await finance.processFinanceStripeEvent(stripe.settleRefund(stripe.refunds[0]!.id));
    expect((await rowFor(second)).status).toBe('refunded');
  });

  it('checking a pending refund reads it from Stripe and starts nothing', async () => {
    stripe.refundStatus = 'pending';
    const { row } = await duplicate();
    await refundByManager(row.id);
    expect((await checkByManager(row.id)).status).toBe('pending');
    stripe.refunds[0]!.status = 'succeeded';
    expect((await checkByManager(row.id)).status).toBe('refunded');
    expect(stripe.refundRequests).toHaveLength(1);
  });

  it('a check, or a click, that finds the refund failed says so and sends nothing', async () => {
    stripe.refundStatus = 'pending';
    for (const act of [checkByManager, refundByManager]) {
      const { row, second } = await duplicate();
      await refundByManager(row.id);
      const refund = stripe.refunds.at(-1)!;
      await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(refund.id));
      const failed = stripe.failRefund(refund.id);
      const requests = stripe.refundRequests.length;
      expect((await act(row.id)).status).toBe('failed');
      expect(stripe.refundRequests).toHaveLength(requests);
      await finance.processFinanceStripeEvent(failed);
      expect(await noticesFor('surplus_refund_failed', refund.id)).toHaveLength(2);
      expect((await rowFor(second)).stripeRefundId).toBe(refund.id);
    }
  });

  it('a check of a row that failed meanwhile sends nothing', async () => {
    const { row } = await duplicate();
    stripe.refuseRefund = { code: 'insufficient_funds', message: 'x' };
    await refundByManager(row.id);
    stripe.refuseRefund = null;
    expect((await checkByManager(row.id)).status).toBe('failed');
    expect(stripe.refundRequests).toHaveLength(1);
  });

  it('a list of refunds read before the retry does not undo the retry', async () => {
    const { row, second } = await duplicate();
    await refundByManager(row.id);
    const first = stripe.refunds[0]!;
    await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(first.id));
    await finance.processFinanceStripeEvent(stripe.failRefund(first.id));
    // Read now, applied after the retry below.
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    let reading = () => {};
    const read = new Promise<void>((resolve) => { reading = resolve; });
    stripe.afterListRefunds = async () => {
      stripe.afterListRefunds = async () => {};
      reading();
      await held;
    };
    const stale = checkByManager(row.id);
    await read;
    await refundByManager(row.id);
    release();
    await stale;
    expect(await rowFor(second)).toMatchObject({
      status: 'refunded',
      stripeRefundId: stripe.refunds[1]!.id,
      refundedCents: AMOUNT,
    });
  });

  it('a late "pending" read does not undo "refunded"', async () => {
    const { second, row } = await duplicate();
    await refundByManager(row.id);
    stripe.refunds[0]!.status = 'pending';
    await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(stripe.refunds[0]!.id));
    expect((await rowFor(second)).status).toBe('refunded');
  });

  it('a late "succeeded" read does not undo "failed"', async () => {
    const { second, row } = await duplicate();
    await refundByManager(row.id);
    const refund = stripe.refunds[0]!;
    await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(refund.id));
    await finance.processFinanceStripeEvent(stripe.failRefund(refund.id));
    refund.status = 'succeeded';
    await finance.processFinanceStripeEvent(stripe.settleRefund(refund.id));
    expect((await rowFor(second)).status).toBe('failed');
  });

  it('Stripe refuses: the row is failed, says why, and can be tried again', async () => {
    const { second, row } = await duplicate();
    stripe.refuseRefund = { code: 'insufficient_funds', message: 'Insufficient funds in your account' };
    expect(await refundByManager(row.id)).toMatchObject({ status: 'failed', failureReason: 'insufficient_funds' });
    expect(stripe.chargeOf(second).amount_refunded).toBe(0);
    stripe.refuseRefund = null;
    expect((await refundByManager(row.id)).status).toBe('refunded');
    expect((await rowFor(second)).failureReason).toBeNull();
  });

  it('after the bank sent a refund back, it can be tried again', async () => {
    const { second, row } = await duplicate();
    await refundByManager(row.id);
    await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(stripe.refunds[0]!.id));
    await finance.processFinanceStripeEvent(stripe.failRefund(stripe.refunds[0]!.id));
    expect((await refundByManager(row.id)).status).toBe('refunded');
    await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(stripe.refunds[1]!.id));
    expect(await rowFor(second)).toMatchObject({ status: 'refunded', stripeRefundId: stripe.refunds[1]!.id });
    expect(await ledgerTotal()).toBe(-AMOUNT);
  });

  it('a stale event for the first, failed refund does not touch the second', async () => {
    const { second, row } = await duplicate();
    await refundByManager(row.id);
    await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(stripe.refunds[0]!.id));
    const failed = stripe.failRefund(stripe.refunds[0]!.id);
    await finance.processFinanceStripeEvent(failed);
    stripe.refundStatus = 'pending';
    await refundByManager(row.id);
    await finance.processFinanceStripeEvent(failed);
    expect(await rowFor(second)).toMatchObject({ status: 'pending', stripeRefundId: stripe.refunds[1]!.id });
  });

  it('the refund fails before its refund was recorded: the event is retried until it was', async () => {
    const { second, row } = await duplicate();
    await refundByManager(row.id);
    const refund = stripe.refunds[0]!;
    const refunded = stripe.chargeRefundedEvent(refund.id);
    const failed = stripe.failRefund(refund.id);
    await expect(finance.processFinanceStripeEvent(failed)).rejects.toThrow(/retry/i);
    await finance.processFinanceStripeEvent(refunded);
    await finance.processFinanceStripeEvent(failed);
    expect((await rowFor(second)).status).toBe('failed');
    expect(await ledgerTotal()).toBe(-2 * AMOUNT);
  });

  it('a failed refund tells the managers, once', async () => {
    const { row } = await duplicate();
    await refundByManager(row.id);
    await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(stripe.refunds[0]!.id));
    const failed = stripe.failRefund(stripe.refunds[0]!.id);
    await finance.processFinanceStripeEvent(failed);
    await finance.processFinanceStripeEvent(failed);
    const notices = await noticesFor('surplus_refund_failed', stripe.refunds[0]!.id);
    expect(notices.map((n) => n.userId).sort()).toEqual([users.manager, users.root].sort());
    expect(notices[0]!.body).toContain('$250.00');
    expect(notices[0]!.actionUrl).toBe(`/communities/${communityId}/payments?tab=refunds`);
  });

  it('a failed-refund notice that cannot be saved makes Stripe redeliver', async () => {
    const { row } = await duplicate();
    await refundByManager(row.id);
    await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(stripe.refunds[0]!.id));
    const failed = stripe.failRefund(stripe.refunds[0]!.id);
    setInAppNoticesFailing(true);
    await expect(finance.processFinanceStripeEvent(failed)).rejects.toThrow(/notice/i);
    setInAppNoticesFailing(false);
    await finance.processFinanceStripeEvent(failed);
    expect(await noticesFor('surplus_refund_failed', stripe.refunds[0]!.id)).toHaveLength(2);
    expect(await ledgerTotal()).toBe(-2 * AMOUNT);
  });

  it('once the bank sent the refund back, that payment counts as paying for the charge again', async () => {
    const { id, first, row } = await duplicate();
    await refundByManager(row.id);
    await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(stripe.refunds[0]!.id));
    await finance.processFinanceStripeEvent(stripe.failRefund(stripe.refunds[0]!.id));
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    expect(await chargeStatus('assessment_line_item', id)).toBe('paid');
  });

  // ── Disputes ─────────────────────────────────────────────────────────────

  it('refunding one payment while the other is disputed leaves the charge paid, as before', async () => {
    const { id, first, second } = await duplicate();
    await finance.processFinanceStripeEvent(stripe.disputeEvent(first));
    await finance.processFinanceStripeEvent(stripe.refundEvent(second));
    expect(await chargeStatus('assessment_line_item', id)).toBe('paid');
  });

  it('a dispute the association won does not stop a refund for ever', async () => {
    const { first, row } = await duplicate();
    await finance.processFinanceStripeEvent(stripe.disputeEvent(first));
    await expect(refundByManager(row.id)).rejects.toMatchObject({ statusCode: 409 });
    await finance.processFinanceStripeEvent(stripe.disputeEvent(first, 'closed', 'won'));
    // Stripe keeps `disputed: true` on the charge.
    expect(stripe.chargeOf(first).disputed).toBe(true);
    expect((await refundByManager(row.id)).status).toBe('refunded');
  });

  it('a surplus payment its own dispute took back is not "refund due"', async () => {
    const { first, second, row } = await duplicate();
    await finance.processFinanceStripeEvent(stripe.disputeEvent(second));
    const listed = (await surplus.listSurplusPayments(communityId, {})).data.find((p) => p.id === row.id);
    expect(listed).toMatchObject({ status: 'open', takenBack: true, paysForCharge: false });
    await finance.processFinanceStripeEvent(stripe.disputeEvent(first));
    const both = (await surplus.listSurplusPayments(communityId, {})).data.find((p) => p.id === row.id);
    expect(both).toMatchObject({ takenBack: true, paysForCharge: false });
  });

  it('a payment for a cancelled charge never "pays for the charge"', async () => {
    const { row } = await cancelledChargePayment();
    const listed = (await surplus.listSurplusPayments(communityId, {})).data.find((p) => p.id === row.id);
    expect(listed).toMatchObject({ takenBack: false, paysForCharge: false });
  });

  it('a dispute opened on a payment already refunded reaches the managers', async () => {
    const { second, row } = await duplicate();
    await refundByManager(row.id);
    const event = stripe.disputeEvent(second);
    await finance.processFinanceStripeEvent(event);
    await finance.processFinanceStripeEvent(event);
    const notices = await noticesFor('surplus_disputed', `dp_${second}`);
    expect(notices.map((n) => n.userId).sort()).toEqual([users.manager, users.root].sort());
    expect(notices[0]!.body).toContain('$250.00');
  });

  it('a dispute on an ordinary payment tells nobody here', async () => {
    const { first } = await paidCharge();
    await finance.processFinanceStripeEvent(stripe.disputeEvent(first));
    expect(await noticesFor('surplus_disputed', `dp_${first}`)).toEqual([]);
  });

  // ── A refund that came back, and the charge ──────────────────────────────

  it.each<PayableType>(['assessment_line_item', 'rent_obligation'])(
    '%s: the charge reopened while a refund was under way is paid again when that refund fails',
    async (type) => {
      stripe.refundStatus = 'pending';
      const { id, first, second, row } = await duplicate(type);
      await refundByManager(row.id);
      const refund = stripe.refunds[0]!;
      await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(refund.id));
      await finance.processFinanceStripeEvent(stripe.refundEvent(first));
      expect(await chargeStatus(type, id)).toBe('pending');
      await finance.processFinanceStripeEvent(stripe.failRefund(refund.id));
      expect(await chargeStatus(type, id)).toBe('paid');
      const table =
        type === 'assessment_line_item' ? kit.dbModule.assessmentLineItems : kit.dbModule.rentObligations;
      const [charge] = await scoped().selectFrom<{ paymentIntentId: string }>(table, {}, eq(table.id, id));
      expect(charge!.paymentIntentId).toBe(second);
    },
  );

  it('a refund of the original that fails puts the original back, and the duplicate is due again', async () => {
    const { first, row } = await duplicate();
    const refunded = stripe.refundEvent(first);
    await finance.processFinanceStripeEvent(refunded);
    await finance.processFinanceStripeEvent(stripe.failRefund(stripe.refunds[0]!.id));
    expect(await ledgerTotal()).toBe(-2 * AMOUNT);
    expect(await noticesFor('surplus_refund_failed', stripe.refunds[0]!.id)).toHaveLength(2);
    const listed = (await surplus.listSurplusPayments(communityId, {})).data.find((p) => p.id === row.id);
    expect(listed).toMatchObject({ status: 'open', paysForCharge: false });
    expect(await rowFor(first)).toBeUndefined();
    expect((await refundByManager(row.id)).status).toBe('refunded');
  });

  it('an ordinary payment whose refund fails pays for its charge again', async () => {
    const { id, first } = await paidCharge('assessment_line_item', 0);
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    expect(await chargeStatus('assessment_line_item', id)).toBe('pending');
    const failed = stripe.failRefund(stripe.refunds[0]!.id);
    await finance.processFinanceStripeEvent(failed);
    await finance.processFinanceStripeEvent(failed);
    expect(await chargeStatus('assessment_line_item', id)).toBe('paid');
    expect(await ledgerTotal()).toBe(-AMOUNT);
    expect(await rowFor(first)).toBeUndefined();
  });

  it('refunded, paid again, and then the refund came back: the first payment is flagged', async () => {
    await setRule(true);
    const { id, first } = await paidCharge('assessment_line_item', 0);
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    const again = await finance.createPaymentIntentForLineItem(communityId, {
      payableType: 'assessment_line_item',
      payableId: id,
      lineItemId: id,
      actorUserId: users.owner,
      allowedUnitId: unitId,
    });
    stripe.settle(again.paymentIntentId);
    await succeed(again.paymentIntentId);
    await finance.processFinanceStripeEvent(stripe.failRefund(stripe.refunds[0]!.id));
    // Flagged, never refunded by the rule: the bank just sent this one back.
    expect(await rowFor(first)).toMatchObject({ reason: 'duplicate', status: 'open', autoRefund: false });
    expect(await rowFor(again.paymentIntentId)).toBeUndefined();
    expect(stripe.refundRequests).toEqual([]);
    expect(await ledgerTotal()).toBe(-2 * AMOUNT);
  });

  it('a failed refund that was never posted is not "put back" out of the next refund', async () => {
    const { second, row } = await duplicate();
    await refundByManager(row.id);
    const first = stripe.refunds[0]!;
    // Its charge.refunded never comes.
    await expect(finance.processFinanceStripeEvent(stripe.failRefund(first.id))).rejects.toThrow(/retry/i);
    await refundByManager(row.id);
    await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(stripe.refunds[1]!.id));
    expect((await rowFor(second)).status).toBe('refunded');
    expect(await ledgerTotal()).toBe(-AMOUNT);
    // And the old failure does not hold up news of the new refund.
    await finance.processFinanceStripeEvent(stripe.settleRefund(stripe.refunds[1]!.id));
  });

  it('refunded again at Stripe before the first failure was handled: the charge stays owed', async () => {
    const { id, first } = await paidCharge('assessment_line_item', 0);
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    const failed = stripe.failRefund(stripe.refunds[0]!.id);
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    await finance.processFinanceStripeEvent(failed);
    expect(await ledgerTotal()).toBe(0);
    expect(await chargeStatus('assessment_line_item', id)).toBe('pending');
  });

  // A charge is owed again only when its payment was refunded in full, so once
  // any of it is held again it is paid, whatever order Stripe tells us in.
  it.each(['in order', 'failure first'])('a part refund that came back: paid, as any part refund leaves it (%s)', async (order) => {
    const { id, first } = await paidCharge('assessment_line_item', 0);
    const events = [stripe.refundEvent(first, 5_000), stripe.refundEvent(first)];
    for (const event of events) await finance.processFinanceStripeEvent(event);
    expect(await chargeStatus('assessment_line_item', id)).toBe('pending');
    const failed = stripe.failRefund(stripe.refunds[0]!.id);
    if (order === 'in order') await finance.processFinanceStripeEvent(failed);
    // Then some of what came back is refunded again.
    const again = stripe.refundEvent(first, 1_000);
    await finance.processFinanceStripeEvent(again);
    await finance.processFinanceStripeEvent(failed);
    expect(await ledgerTotal()).toBe(-4_000);
    expect(await chargeStatus('assessment_line_item', id)).toBe('paid');
  });

  it("a refund that failed before its payment was recorded records the payment as the charge's own", async () => {
    const { id, first } = await (async () => {
      const charge = await newCharge();
      const form = await finance.createPaymentIntentForLineItem(communityId, {
        payableType: 'assessment_line_item',
        payableId: charge,
        lineItemId: charge,
        actorUserId: users.owner,
        allowedUnitId: unitId,
      });
      stripe.settle(form.paymentIntentId);
      return { id: charge, first: form.paymentIntentId };
    })();
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    // Its success event was answered while nothing was held, so it never comes again.
    await succeed(first);
    expect(await chargeStatus('assessment_line_item', id)).toBe('pending');
    const failed = stripe.failRefund(stripe.refunds[0]!.id);
    await finance.processFinanceStripeEvent(failed);
    expect(await chargeStatus('assessment_line_item', id)).toBe('paid');
    await finance.processFinanceStripeEvent(failed);
    await succeed(first);
    expect(await chargeStatus('assessment_line_item', id)).toBe('paid');
    expect(await rowFor(first)).toBeUndefined();
    expect(await ledgerTotal()).toBe(-AMOUNT);
  });

  it('a refund that failed because of a dispute leaves the charge as any disputed charge: paid', async () => {
    const { id, first } = await paidCharge('assessment_line_item', 0);
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    const refund = stripe.refunds[0]!.id;
    await finance.processFinanceStripeEvent(stripe.failRefund(refund, 'charge_for_pending_refund_disputed'));
    expect(await chargeStatus('assessment_line_item', id)).toBe('paid');
    const [notice] = await noticesFor('surplus_refund_failed', refund);
    expect(notice!.body).toMatch(/disput/i);
    expect(notice!.body).not.toMatch(/still held/i);
  });

  it('after a refund that failed, a charge that is owed can be paid and one that is paid cannot', async () => {
    const { id, first } = await paidCharge('assessment_line_item', 0);
    const open = () => finance.createPaymentIntentForLineItem(communityId, {
      payableType: 'assessment_line_item',
      payableId: id,
      lineItemId: id,
      actorUserId: users.owner,
      allowedUnitId: unitId,
    });
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    await finance.processFinanceStripeEvent(stripe.failRefund(stripe.refunds[0]!.id));
    await expect(open()).rejects.toMatchObject({ statusCode: 422 });
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    expect(await chargeStatus('assessment_line_item', id)).toBe('pending');
    await expect(open()).resolves.toMatchObject({ paymentIntentId: expect.any(String) });
  });

  it('paid again with its success event answered too early: the first payment is listed', async () => {
    const id = await newCharge();
    const open = () => finance.createPaymentIntentForLineItem(communityId, {
      payableType: 'assessment_line_item',
      payableId: id,
      lineItemId: id,
      actorUserId: users.owner,
      allowedUnitId: unitId,
    });
    const first = (await open()).paymentIntentId;
    stripe.settle(first);
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    await succeed(first);
    const again = (await open()).paymentIntentId;
    stripe.settle(again);
    await succeed(again);
    await finance.processFinanceStripeEvent(stripe.failRefund(stripe.refunds[0]!.id));
    expect(await rowFor(first)).toMatchObject({ status: 'open', amountCents: AMOUNT });
    expect(await ledgerTotal()).toBe(-2 * AMOUNT);
  });

  /** A payment answered while refunded in full, its charge paid again, and then its refund came back. */
  async function returnedAfterPaidAgain() {
    const id = await newCharge();
    const open = () => finance.createPaymentIntentForLineItem(communityId, {
      payableType: 'assessment_line_item',
      payableId: id,
      lineItemId: id,
      actorUserId: users.owner,
      allowedUnitId: unitId,
    });
    const first = (await open()).paymentIntentId;
    stripe.settle(first);
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    await succeed(first);
    const again = (await open()).paymentIntentId;
    stripe.settle(again);
    await succeed(again);
    return { first, again, failed: stripe.failRefund(stripe.refunds[0]!.id) };
  }

  it('rule on: a duplicate refunded in the dashboard before it was recorded is not refunded a second time', async () => {
    await setRule(true);
    const { extras } = await paidCharge();
    const duplicateIntent = extras[0]!;
    // Refunded in full at Stripe; its success event has not been recorded.
    await finance.processFinanceStripeEvent(stripe.refundEvent(duplicateIntent));

    expect(stripe.refundRequests).toEqual([]);
    expect(await rowFor(duplicateIntent)).toMatchObject({ status: 'refunded' });
    await succeed(duplicateIntent); // the late success event changes nothing
    expect(stripe.refundRequests).toEqual([]);
  });

  it('rule on: a refund that failed before its payment or its refund was recorded lists the payment for a person', async () => {
    await setRule(true);
    const id = await newCharge();
    const open = () => finance.createPaymentIntentForLineItem(communityId, {
      payableType: 'assessment_line_item',
      payableId: id,
      lineItemId: id,
      actorUserId: users.owner,
      allowedUnitId: unitId,
    });
    const first = (await open()).paymentIntentId;
    stripe.settle(first);
    stripe.refundEvent(first); // refunded at Stripe; its charge.refunded not delivered yet
    await succeed(first); // answered while refunded in full: nothing recorded
    const again = (await open()).paymentIntentId;
    stripe.settle(again);
    await succeed(again);

    // The refund comes back before its charge.refunded was ever processed.
    await finance.processFinanceStripeEvent(stripe.failRefund(stripe.refunds[0]!.id)).catch(() => {});

    expect(await rowFor(first)).toMatchObject({ status: 'open', autoRefund: false });
    expect(stripe.refundRequests).toEqual([]);
  });

  it('rule on: a payment the bank just sent back is listed for a person, never refunded again by the rule', async () => {
    await setRule(true);
    const { first, failed } = await returnedAfterPaidAgain();
    await finance.processFinanceStripeEvent(failed);
    expect(await rowFor(first)).toMatchObject({ status: 'open', autoRefund: false });
    expect(stripe.refundRequests).toEqual([]);
  });

  it.each([true, false])('recorded late, and the step after recording failed: the redelivery still tells the managers (rule on: %s)', async (on) => {
    await setRule(on);
    const { first, failed } = await returnedAfterPaidAgain();
    // The payment is put back on the ledger and listed, then telling the
    // managers fails, so the event fails and Stripe delivers it again.
    setInAppNoticesFailing(true);
    try {
      await expect(finance.processFinanceStripeEvent(failed)).rejects.toThrow();
    } finally {
      setInAppNoticesFailing(false);
    }
    expect(await rowFor(first)).toMatchObject({ status: 'open', autoRefund: false });
    await finance.processFinanceStripeEvent(failed);
    const notices = await noticesFor('surplus_payment', first);
    expect(notices).toHaveLength(2);
    expect(notices[0]!.title).toBe('Duplicate payment: refund due');
    expect(stripe.refundRequests).toEqual([]);
  });

  it('a payment flagged by a late charge.refunded is announced', async () => {
    const { id, first } = await paidCharge('assessment_line_item', 0);
    const part = stripe.refundEvent(first, 5_000);
    const rest = stripe.refundEvent(first);
    await finance.processFinanceStripeEvent(rest);
    const again = await finance.createPaymentIntentForLineItem(communityId, {
      payableType: 'assessment_line_item',
      payableId: id,
      lineItemId: id,
      actorUserId: users.owner,
      allowedUnitId: unitId,
    });
    stripe.settle(again.paymentIntentId);
    await succeed(again.paymentIntentId);
    const failed = stripe.failRefund(stripe.refunds[0]!.id);
    await expect(finance.processFinanceStripeEvent(failed)).rejects.toThrow(/retry/i);
    await finance.processFinanceStripeEvent(part);
    expect(await rowFor(first)).toMatchObject({ status: 'open' });
    expect(await noticesFor('surplus_payment', first)).toHaveLength(2);
  });

  it('a failed-refund notice points at the screen and promises nothing the screen may not offer', async () => {
    const { row } = await duplicate();
    await refundByManager(row.id);
    const refund = stripe.refunds.at(-1)!;
    await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(refund.id));
    await finance.processFinanceStripeEvent(stripe.failRefund(refund.id));
    const [notice] = await noticesFor('surplus_refund_failed', refund.id);
    expect(notice!.body).toMatch(/in Payments under Refunds/);
    expect(notice!.body).not.toMatch(/try again|see why/);
  });

  it('a notice about a payment that cannot be refunded yet does not say it can be', async () => {
    const { first, failed } = await returnedAfterPaidAgain();
    await finance.processFinanceStripeEvent(stripe.disputeEvent(first));
    await finance.processFinanceStripeEvent(failed);
    const [notice] = await noticesFor('surplus_payment', first);
    expect(notice!.body).toMatch(/Review it in Payments under Refunds/);
    expect(notice!.body).not.toMatch(/You can refund it/);
  });

  it.each([[false, true], [true, false]])('the notice mentions the automatic rule only while it is off (rule on: %s)', async (on, mentioned) => {
    await setRule(on);
    const { first, failed } = await returnedAfterPaidAgain();
    await finance.processFinanceStripeEvent(failed);
    const [notice] = await noticesFor('surplus_payment', first);
    expect(/automatic/i.test(notice!.body!)).toBe(mentioned);
  });

  it('a refund event for a payment already announced does not depend on a second read of Stripe', async () => {
    const { second, row } = await duplicate();
    await refundByManager(row.id);
    let lists = 0;
    stripe.isDown = (method) => method === 'listRefunds' && ++lists === 2;
    await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(stripe.refunds[0]!.id));
    expect(await noticesFor('surplus_payment', `${second}:unconfirmed`)).toEqual([]);
  });

  it('rule on: a refund that came back before the payment was recorded stops the rule', async () => {
    await setRule(true);
    const { extras } = await paidCharge();
    const second = extras[0]!;
    const event = stripe.succeededEvent(second);
    stripe.refundEvent(second);
    stripe.failRefund(stripe.refunds[0]!.id);
    await finance.processFinanceStripeEvent(event);
    expect(await rowFor(second)).toMatchObject({ status: 'open', autoRefund: false });
    expect(stripe.refundRequests).toEqual([]);
    const [notice] = await noticesFor('surplus_payment', second);
    expect(notice!.title).toBe('Duplicate payment: refund due');
  });

  it('rule on: a part refund that came back before the rule got to it stops the rule', async () => {
    await setRule(true);
    const { extras } = await paidCharge();
    const second = extras[0]!;
    const event = stripe.succeededEvent(second);
    stripe.isDown = (method) => method === 'listRefunds';
    await expect(finance.processFinanceStripeEvent(event)).rejects.toThrow();
    stripe.isDown = () => false;
    await finance.processFinanceStripeEvent(stripe.refundEvent(second, 10_000));
    await finance.processFinanceStripeEvent(stripe.failRefund(stripe.refunds[0]!.id));
    await finance.processFinanceStripeEvent(event);
    expect(await rowFor(second)).toMatchObject({ status: 'open', autoRefund: false });
    expect(stripe.refundRequests).toEqual([]);
    expect(await noticesFor('surplus_payment', second)).toHaveLength(2);
  });

  it('settling the charge again cancels the form opened for it meanwhile', async () => {
    const { id, first } = await paidCharge('assessment_line_item', 0);
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    const form = await finance.createPaymentIntentForLineItem(communityId, {
      payableType: 'assessment_line_item',
      payableId: id,
      lineItemId: id,
      actorUserId: users.owner,
      allowedUnitId: unitId,
    });
    await finance.processFinanceStripeEvent(stripe.failRefund(stripe.refunds[0]!.id));
    expect(await chargeStatus('assessment_line_item', id)).toBe('paid');
    expect(stripe.intent(form.paymentIntentId).status).toBe('canceled');
  });

  it('paid again after a part refund came back: the whole payment is listed, with what was returned', async () => {
    const { id, first } = await paidCharge('assessment_line_item', 0);
    await finance.processFinanceStripeEvent(stripe.refundEvent(first, 20_000));
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    const again = await finance.createPaymentIntentForLineItem(communityId, {
      payableType: 'assessment_line_item',
      payableId: id,
      lineItemId: id,
      actorUserId: users.owner,
      allowedUnitId: unitId,
    });
    stripe.settle(again.paymentIntentId);
    await succeed(again.paymentIntentId);
    const failed = stripe.failRefund(stripe.refunds[1]!.id);
    await finance.processFinanceStripeEvent(failed);
    const row = await rowFor(first);
    expect(row).toMatchObject({ amountCents: AMOUNT, refundedCents: 20_000, status: 'open' });
    expect((await refundByManager(row.id)).status).toBe('refunded');
    expect(stripe.chargeOf(first).amount_refunded).toBe(AMOUNT);
  });

  it('paid again, and the first payment was returned after all: nothing is listed', async () => {
    const { id, first } = await paidCharge('assessment_line_item', 0);
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    const failed = stripe.failRefund(stripe.refunds[0]!.id);
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    const again = await finance.createPaymentIntentForLineItem(communityId, {
      payableType: 'assessment_line_item',
      payableId: id,
      lineItemId: id,
      actorUserId: users.owner,
      allowedUnitId: unitId,
    });
    stripe.settle(again.paymentIntentId);
    await succeed(again.paymentIntentId);
    await finance.processFinanceStripeEvent(failed);
    expect(await rowFor(first)).toBeUndefined();
  });

  it('a success event that arrives after its refund failed and the charge was paid again is recorded once', async () => {
    const id = await newCharge();
    const open = () => finance.createPaymentIntentForLineItem(communityId, {
      payableType: 'assessment_line_item',
      payableId: id,
      lineItemId: id,
      actorUserId: users.owner,
      allowedUnitId: unitId,
    });
    const first = (await open()).paymentIntentId;
    stripe.settle(first);
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    const again = (await open()).paymentIntentId;
    stripe.settle(again);
    await succeed(again);
    await finance.processFinanceStripeEvent(stripe.failRefund(stripe.refunds[0]!.id));
    await succeed(first);
    expect(await rowFor(first)).toMatchObject({ status: 'open', amountCents: AMOUNT });
    expect(await ledgerTotal()).toBe(-2 * AMOUNT);
  });

  it('charge.refunded that arrives after its refund was given up on puts the payment back', async () => {
    const { id, first } = await paidCharge('assessment_line_item', 0);
    const refunded = stripe.refundEvent(first);
    const failed = stripe.failRefund(stripe.refunds[0]!.id);
    // More than a day old: no longer retried.
    await finance.processFinanceStripeEvent({ ...failed, created: failed.created - 25 * 60 * 60 });
    await finance.processFinanceStripeEvent(refunded);
    expect(await chargeStatus('assessment_line_item', id)).toBe('paid');
    expect(await ledgerTotal()).toBe(-AMOUNT);
  });

  it('two part refunds that both come back are both announced', async () => {
    const { second } = await duplicate();
    await finance.processFinanceStripeEvent(stripe.refundEvent(second, 10_000));
    await finance.processFinanceStripeEvent(stripe.refundEvent(second));
    for (const refund of [...stripe.refunds].reverse()) {
      await finance.processFinanceStripeEvent(stripe.failRefund(refund.id));
    }
    for (const refund of stripe.refunds) {
      expect(await noticesFor('surplus_refund_failed', refund.id)).toHaveLength(2);
    }
  });

  it('a second failed refund not posted yet is not put back out of the first', async () => {
    const { row } = await duplicate();
    await refundByManager(row.id);
    await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(stripe.refunds[0]!.id));
    await finance.processFinanceStripeEvent(stripe.failRefund(stripe.refunds[0]!.id));
    await refundByManager(row.id);
    await expect(
      finance.processFinanceStripeEvent(stripe.failRefund(stripe.refunds[1]!.id)),
    ).rejects.toThrow(/retry/i);
    expect(await ledgerTotal()).toBe(-2 * AMOUNT);
  });

  it('a retry whose answer is lost does not still name the refund before it', async () => {
    const { row, second } = await duplicate();
    await refundByManager(row.id);
    await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(stripe.refunds[0]!.id));
    await finance.processFinanceStripeEvent(stripe.failRefund(stripe.refunds[0]!.id));
    stripe.isDown = (method) => method === 'refund';
    await expect(refundByManager(row.id)).rejects.toMatchObject({ statusCode: 503 });
    expect(await rowFor(second)).toMatchObject({ status: 'pending', stripeRefundId: null });
  });

  it('news of a refund that worked is not announced as a failure, nor is an old failure after a retry', async () => {
    stripe.refundStatus = 'pending';
    const { row } = await duplicate();
    await refundByManager(row.id);
    const first = stripe.refunds[0]!;
    await finance.processFinanceStripeEvent(stripe.chargeRefundedEvent(first.id));
    const failed = stripe.failRefund(first.id);
    await checkByManager(row.id);
    await refundByManager(row.id);
    await finance.processFinanceStripeEvent(failed);
    expect(await noticesFor('surplus_refund_failed', first.id)).toEqual([]);
    await finance.processFinanceStripeEvent(stripe.settleRefund(stripe.refunds[1]!.id));
    expect(await noticesFor('surplus_refund_failed', stripe.refunds[1]!.id)).toEqual([]);
  });

  it('the answer was lost and that refund then failed: the row says so', async () => {
    const { row, second } = await duplicate();
    stripe.loseRefundAnswer = true;
    await expect(refundByManager(row.id)).rejects.toMatchObject({ statusCode: 503 });
    const refund = stripe.refunds[0]!;
    await finance.processFinanceStripeEvent(stripe.failRefund(refund.id)).catch(() => {});
    expect(await rowFor(second)).toMatchObject({
      status: 'failed',
      stripeRefundId: refund.id,
      failureReason: 'expired_or_canceled_card',
    });
  });

  it('a part refund that fails while a request is unanswered is announced', async () => {
    const { second, row } = await duplicate();
    await finance.processFinanceStripeEvent(stripe.refundEvent(second, 10_000));
    stripe.isDown = (method) => method === 'refund';
    await expect(refundByManager(row.id)).rejects.toMatchObject({ statusCode: 503 });
    stripe.isDown = () => false;
    await finance.processFinanceStripeEvent(stripe.failRefund(stripe.refunds[0]!.id));
    expect(await noticesFor('surplus_refund_failed', stripe.refunds[0]!.id)).toHaveLength(2);
  });

  it('a list read before one of two refunds failed, applied after, does not say refunded', async () => {
    const { second, row } = await duplicate();
    await finance.processFinanceStripeEvent(stripe.refundEvent(second, 10_000));
    await finance.processFinanceStripeEvent(stripe.refundEvent(second));
    const part = stripe.refunds[0]!;
    await finance.processFinanceStripeEvent(stripe.failRefund(part.id));
    expect((await rowFor(second)).status).toBe('failed');
    part.status = 'succeeded';
    await checkByManager(row.id);
    expect((await rowFor(second)).status).toBe('failed');
  });

  // ── Events that came before the payment was recorded ─────────────────────

  it('Stripe unreadable while recording, rule off: what it turns out to be is still said', async () => {
    const { extras } = await paidCharge();
    const event = stripe.succeededEvent(extras[0]!);
    stripe.isDown = (method) => method === 'listRefunds';
    await expect(finance.processFinanceStripeEvent(event)).rejects.toThrow();
    expect(await noticesFor('surplus_payment', `${extras[0]}:unconfirmed`)).toHaveLength(2);
    stripe.isDown = () => false;
    stripe.refundEvent(extras[0]!);
    await finance.processFinanceStripeEvent(event);
    const [notice] = await noticesFor('surplus_payment', extras[0]!);
    expect(notice!.title).toBe('Duplicate payment: already refunded');
  });

  it.each(['the failure', 'a late charge.refunded'])("%s whose metadata names another unit's charge does not settle it", async (order) => {
    const { first } = await paidCharge('assessment_line_item', 0);
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    const [otherUnit] = await scoped().insert(kit.dbModule.units, {
      unitNumber: `SUR-X-${runNumber}-${kit.runSuffix}`,
      building: 'A',
      floor: 1,
    });
    const [other] = await scoped().insert(kit.dbModule.assessmentLineItems, {
      assessmentId: null,
      unitId: readNumberField(otherUnit!, 'id'),
      amountCents: AMOUNT,
      dueDate: '2026-01-15',
      status: 'pending',
      lateFeeCents: 0,
    });
    const otherId = readNumberField(other!, 'id');
    const intent = stripe.intent(first);
    for (const key of Object.keys(intent.metadata)) {
      if (/^(payableId|lineItemId|assessmentLineItemId)$/.test(key)) intent.metadata[key] = String(otherId);
    }
    if (order === 'the failure') {
      await finance.processFinanceStripeEvent(stripe.failRefund(stripe.refunds[0]!.id));
    } else {
      // Refunded and failed again, and told in that order only now.
      const failed = stripe.failRefund(stripe.refunds[0]!.id);
      const refunded = stripe.refundEvent(first);
      stripe.failRefund(stripe.refunds[1]!.id);
      await finance.processFinanceStripeEvent(refunded);
      await finance.processFinanceStripeEvent(failed);
    }
    expect(await chargeStatus('assessment_line_item', otherId)).toBe('pending');
  });

  it('a page of payments costs the same reads however many rows it has, and keeps them apart', async () => {
    const payables: Array<{ payableType: PayableType; payableId: number; unitId: number }> = [];
    const firsts: string[] = [];
    for (const type of ['assessment_line_item', 'rent_obligation', 'assessment_line_item'] as const) {
      const { id, first } = await duplicate(type);
      payables.push({ payableType: type, payableId: id, unitId });
      firsts.push(first);
    }
    await finance.processFinanceStripeEvent(stripe.disputeEvent(firsts[0]!));
    const ledger = await import('../../src/lib/finance/payable-ledger');
    const client = scoped();
    let reads = 0;
    const counting = new Proxy(client, {
      get(target, key) {
        if (key === 'selectFrom') reads += 1;
        return Reflect.get(target, key);
      },
    });
    const standing = await ledger.standingByCharge(counting, payables);
    expect(reads).toBe(1);
    expect(payables.map((p) => ledger.standingOf(standing, p, 'count').size)).toEqual([1, 2, 2]);
    expect(payables.map((p) => ledger.standingOf(standing, p, 'ignore').size)).toEqual([2, 2, 2]);
    expect(ledger.standingOf(standing, payables[1]!, 'count')).toContain(firsts[1]);
  });

  it('a part refund made before the payment was recorded is known from the start', async () => {
    const { extras } = await paidCharge();
    stripe.refundEvent(extras[0]!, 10_000);
    await succeed(extras[0]!);
    expect(await rowFor(extras[0]!)).toMatchObject({ status: 'open', refundedCents: 10_000 });
  });

  it('refunded in Stripe while the payment was being recorded: nobody is asked to refund it', async () => {
    const { first, extras } = await paidCharge();
    const event = stripe.succeededEvent(extras[0]!);
    stripe.beforeListRefunds = async () => {
      stripe.beforeListRefunds = async () => {};
      stripe.refundEvent(extras[0]!);
    };
    await finance.processFinanceStripeEvent(event);
    expect((await rowFor(extras[0]!)).status).toBe('refunded');
    const [notice] = await noticesFor('surplus_payment', extras[0]!);
    expect(notice!.title).toBe('Duplicate payment: already refunded');
    expect(stripe.chargeOf(first).amount_refunded).toBe(0);
  });

  it('a payment on the platform account is left to the Stripe dashboard', async () => {
    const { row } = await duplicate();
    const table = kit.dbModule.surplusPayments;
    await scoped().update(table, { stripeAccountId: null }, eq(table.id, row.id));
    await expect(refundByManager(row.id)).rejects.toMatchObject({ statusCode: 409 });
    expect(stripe.refundRequests).toEqual([]);
  });

  // ── Stripe does not answer ───────────────────────────────────────────────

  it('Stripe is down before anything was asked: nothing is claimed', async () => {
    const { row, second } = await duplicate();
    stripe.isDown = () => true;
    await expect(refundByManager(row.id)).rejects.toMatchObject({ statusCode: 503 });
    expect(await rowFor(second)).toMatchObject({ status: 'open', attempt: 0 });
  });

  it('the answer is lost: pending, never done and never sent twice', async () => {
    const { row, second } = await duplicate();
    stripe.loseRefundAnswer = true;
    await expect(refundByManager(row.id)).rejects.toMatchObject({ statusCode: 503 });
    expect(await rowFor(second)).toMatchObject({ status: 'pending', stripeRefundId: null });
    stripe.loseRefundAnswer = false;
    expect((await checkByManager(row.id)).status).toBe('refunded');
    expect(stripe.refunds).toHaveLength(1);
    expect(stripe.refundRequests).toHaveLength(1);
  });

  it('the request never arrived: it waits, then says it failed, and can be tried again', async () => {
    const { row, second } = await duplicate();
    stripe.isDown = (method) => method === 'refund';
    await expect(refundByManager(row.id)).rejects.toMatchObject({ statusCode: 503 });
    stripe.isDown = () => false;
    expect((await checkByManager(row.id)).status).toBe('pending');
    expect(stripe.refunds).toHaveLength(0);
    await age(row.id, 10);
    expect(await checkByManager(row.id)).toMatchObject({ status: 'failed', failureReason: 'not_confirmed' });
    expect(stripe.refunds).toHaveLength(0);
    expect((await refundByManager(row.id)).status).toBe('refunded');
    expect((await rowFor(second)).attempt).toBe(2);
  });

  it('a retry after a lost request checks again that another payment covers the charge', async () => {
    const { row, first, second } = await duplicate();
    stripe.isDown = (method) => method === 'refund';
    await expect(refundByManager(row.id)).rejects.toMatchObject({ statusCode: 503 });
    stripe.isDown = () => false;
    await age(row.id, 10);
    await refundByManager(row.id);
    await finance.processFinanceStripeEvent(stripe.refundEvent(first));
    await expect(refundByManager(row.id)).rejects.toMatchObject({ statusCode: 409 });
    expect(stripe.chargeOf(second).amount_refunded).toBe(0);
  });

  // ── Audit ────────────────────────────────────────────────────────────────

  it('a request is audited before Stripe is asked, with who and how much', async () => {
    const { row } = await duplicate();
    let auditedFirst = false;
    stripe.beforeRefund = async () => {
      auditedFirst = (await auditFor(row.id)).length === 1;
    };
    await refundByManager(row.id);
    expect(auditedFirst).toBe(true);
    const [entry] = await auditFor(row.id);
    expect(entry).toMatchObject({
      userId: users.manager,
      newValues: { status: 'pending', attempt: 1, amountCents: AMOUNT, method: 'manual' },
    });
  });

  // ── The automatic rule ───────────────────────────────────────────────────

  it('off by default: nothing is refunded', async () => {
    const { second } = await duplicate();
    expect(stripe.refundRequests).toEqual([]);
    expect((await rowFor(second)).status).toBe('open');
    const notices = await noticesFor('surplus_payment', second);
    expect(notices.map((n) => n.userId).sort()).toEqual([users.manager, users.root].sort());
    expect(notices[0]!.actionUrl).toBe(`/communities/${communityId}/payments?tab=refunds`);
  });

  it('on: a duplicate is refunded, once, and the notice says what was refunded', async () => {
    await setRule(true);
    const { second, row } = await duplicate();
    await succeed(second);
    expect(stripe.refunds).toHaveLength(1);
    expect(row).toMatchObject({ status: 'refunded', autoRefund: true, requestedByUserId: null });
    const notices = await noticesFor('surplus_payment', second);
    expect(notices).toHaveLength(2);
    expect(notices[0]!.title).toBe('Duplicate payment refunded automatically');
    expect(notices[0]!.body).toContain('$250.00');
    const [entry] = await auditFor(row.id);
    expect(entry).toMatchObject({ userId: null, newValues: { method: 'automatic' } });
  });

  it('on, by bank: the notice says it was sent, not that it arrived', async () => {
    await setRule(true);
    stripe.refundStatus = 'pending';
    const { second } = await duplicate();
    const [notice] = await noticesFor('surplus_payment', second);
    expect(notice!.title).toBe('Duplicate payment: automatic refund under way');
  });

  it('on: a payment for a cancelled charge is left to a person', async () => {
    await setRule(true);
    const { row } = await cancelledChargePayment();
    expect(row).toMatchObject({ status: 'open', autoRefund: false });
    expect(stripe.refundRequests).toEqual([]);
  });

  it('turning it on does not touch a duplicate recorded before', async () => {
    const { second } = await duplicate();
    await setRule(true);
    await succeed(second);
    expect(await rowFor(second)).toMatchObject({ status: 'open', autoRefund: false });
    expect(stripe.refundRequests).toEqual([]);
  });

  it('turned off between recording and refunding: not refunded', async () => {
    await setRule(true);
    const { extras } = await paidCharge();
    const event = stripe.succeededEvent(extras[0]!);
    stripe.isDown = (method) => method === 'listRefunds';
    await expect(finance.processFinanceStripeEvent(event)).rejects.toThrow();
    stripe.isDown = () => false;
    await setRule(false);
    await finance.processFinanceStripeEvent(event);
    expect(stripe.refundRequests).toEqual([]);
    expect((await rowFor(extras[0]!)).status).toBe('open');
  });

  it('Stripe is down when the rule runs: the event is retried and the refund made then', async () => {
    await setRule(true);
    const { extras } = await paidCharge();
    const event = stripe.succeededEvent(extras[0]!);
    stripe.isDown = (method) => method === 'listRefunds';
    await expect(finance.processFinanceStripeEvent(event)).rejects.toThrow();
    expect(await noticesFor('surplus_payment', `${extras[0]}:unconfirmed`)).toHaveLength(2);
    stripe.isDown = () => false;
    await finance.processFinanceStripeEvent(event);
    await finance.processFinanceStripeEvent(event);
    expect((await rowFor(extras[0]!)).status).toBe('refunded');
    expect(stripe.refunds).toHaveLength(1);
    const [notice] = await noticesFor('surplus_payment', extras[0]!);
    expect(notice!.title).toBe('Duplicate payment refunded automatically');
  });

  it.each<[string, () => Promise<void> | void, RegExp]>([
    ['Stripe refuses', () => { stripe.refuseRefund = { code: 'insufficient_funds', message: 'x' }; }, /automatic refund failed/],
    ['the rule was turned off', () => setRule(false), /refund due/],
  ])('told "not confirmed yet", then %s: the managers are told that too', async (_name, change, title) => {
    await setRule(true);
    const { extras } = await paidCharge();
    const event = stripe.succeededEvent(extras[0]!);
    stripe.isDown = (method) => method === 'listRefunds';
    await expect(finance.processFinanceStripeEvent(event)).rejects.toThrow();
    stripe.isDown = () => false;
    await change();
    await finance.processFinanceStripeEvent(event);
    const notices = await noticesFor('surplus_payment', extras[0]!);
    expect(notices).toHaveLength(2);
    expect(notices[0]!.title).toMatch(title);
  });

  it('a request that never arrived: the redelivery says it failed, in those words', async () => {
    await setRule(true);
    const { extras } = await paidCharge();
    const event = stripe.succeededEvent(extras[0]!);
    stripe.isDown = (method) => method === 'refund';
    await expect(finance.processFinanceStripeEvent(event)).rejects.toThrow();
    stripe.isDown = () => false;
    await age((await rowFor(extras[0]!)).id, 10);
    await finance.processFinanceStripeEvent(event);
    const [notice] = await noticesFor('surplus_payment', extras[0]!);
    expect(notice!.title).toBe('Duplicate payment: automatic refund failed');
    expect(notice!.body).toMatch(/never received/i);
    expect(stripe.refundRequests).toEqual([]);
  });

  it('turned off and on again before the retry: that duplicate stays with a person', async () => {
    await setRule(true);
    const { extras } = await paidCharge();
    const event = stripe.succeededEvent(extras[0]!);
    stripe.isDown = (method) => method === 'listRefunds';
    await expect(finance.processFinanceStripeEvent(event)).rejects.toThrow();
    stripe.isDown = () => false;
    await setRule(false);
    await setRule(true);
    await finance.processFinanceStripeEvent(event);
    expect(stripe.refundRequests).toEqual([]);
  });

  it.each<[string, (id: number) => Promise<unknown>]>([
    // Straight into the settings: turning it off in the app also releases the row.
    ['the rule is turned off', () => settings.mergeCommunitySettings(communityId, { autoRefundDuplicatePayments: false })],
    ['the charge is cancelled', (id) => scoped().update(
      kit.dbModule.assessmentLineItems, { status: 'waived' }, eq(kit.dbModule.assessmentLineItems.id, id),
    )],
  ])('%s between the checks and the claim: nothing is refunded', async (_name, change) => {
    await setRule(true);
    const { id, first, extras } = await paidCharge();
    stripe.beforeRetrieve = async (intentId) => {
      if (intentId !== first) return;
      stripe.beforeRetrieve = async () => {};
      await change(id);
    };
    await succeed(extras[0]!);
    expect(stripe.refundRequests).toEqual([]);
    expect((await rowFor(extras[0]!)).status).toBe('open');
  });

  it('the rule is not credited with a refund someone else made', async () => {
    await setRule(true);
    const { extras } = await paidCharge();
    const event = stripe.succeededEvent(extras[0]!);
    stripe.beforeListRefunds = async () => {
      stripe.beforeListRefunds = async () => {};
      stripe.refundEvent(extras[0]!);
    };
    await finance.processFinanceStripeEvent(event);
    const [notice] = await noticesFor('surplus_payment', extras[0]!);
    expect(notice!.title).toBe('Duplicate payment: already refunded');
  });

  it('the rule loses the answer: the redelivery finds the refund instead of sending another', async () => {
    await setRule(true);
    const { extras } = await paidCharge();
    const event = stripe.succeededEvent(extras[0]!);
    stripe.loseRefundAnswer = true;
    await expect(finance.processFinanceStripeEvent(event)).rejects.toThrow();
    stripe.loseRefundAnswer = false;
    await finance.processFinanceStripeEvent(event);
    expect((await rowFor(extras[0]!)).status).toBe('refunded');
    expect(stripe.refunds).toHaveLength(1);
  });

  it('a notice lost after the automatic refund is sent by the redelivery', async () => {
    await setRule(true);
    const { extras } = await paidCharge();
    const event = stripe.succeededEvent(extras[0]!);
    setInAppNoticesFailing(true);
    await expect(finance.processFinanceStripeEvent(event)).rejects.toThrow(/notice/i);
    setInAppNoticesFailing(false);
    expect((await rowFor(extras[0]!)).status).toBe('refunded');
    await finance.processFinanceStripeEvent(event);
    const notices = await noticesFor('surplus_payment', extras[0]!);
    expect(notices).toHaveLength(2);
    expect(notices[0]!.title).toBe('Duplicate payment refunded automatically');
    expect(stripe.refunds).toHaveLength(1);
  });

  it('the rule is refused by Stripe: failed, the notice says so, and nothing is retried by itself', async () => {
    await setRule(true);
    stripe.refuseRefund = { code: 'insufficient_funds', message: 'Insufficient funds' };
    const { second } = await duplicate();
    await succeed(second);
    expect((await rowFor(second)).status).toBe('failed');
    expect(stripe.refundRequests).toHaveLength(1);
    const [notice] = await noticesFor('surplus_payment', second);
    expect(notice!.title).toBe('Duplicate payment: automatic refund failed');
  });

  it('refused by Stripe, then the notice is lost: the redelivery still says it failed', async () => {
    await setRule(true);
    const { extras } = await paidCharge();
    const event = stripe.succeededEvent(extras[0]!);
    stripe.refuseRefund = { code: 'insufficient_funds', message: 'x' };
    setInAppNoticesFailing(true);
    await expect(finance.processFinanceStripeEvent(event)).rejects.toThrow(/notice/i);
    setInAppNoticesFailing(false);
    stripe.chargeOf(extras[0]!).disputed = true;
    await finance.processFinanceStripeEvent(event);
    const [notice] = await noticesFor('surplus_payment', extras[0]!);
    expect(notice!.title).toBe('Duplicate payment: automatic refund failed');
  });

  it('recorded with the rule off, notice lost, rule on: the notice does not speak for the rule', async () => {
    const { extras } = await paidCharge();
    const event = stripe.succeededEvent(extras[0]!);
    setInAppNoticesFailing(true);
    await expect(finance.processFinanceStripeEvent(event)).rejects.toThrow(/notice/i);
    setInAppNoticesFailing(false);
    await setRule(true);
    stripe.chargeOf(extras[0]!).disputed = true;
    await finance.processFinanceStripeEvent(event);
    const [notice] = await noticesFor('surplus_payment', extras[0]!);
    expect(notice!.body).not.toMatch(/automatically\. /);
  });

  it('the rule does not refund a payment it cannot show is covered, and says so', async () => {
    await setRule(true);
    const { first, extras } = await paidCharge();
    stripe.chargeOf(first).disputed = true;
    await succeed(extras[0]!);
    expect(stripe.refundRequests).toEqual([]);
    expect((await rowFor(extras[0]!)).status).toBe('open');
    const [notice] = await noticesFor('surplus_payment', extras[0]!);
    expect(notice!.title).toBe('Duplicate payment: refund due');
    expect(notice!.body).toMatch(/not refunded automatically/i);
  });

  // ── Routes ───────────────────────────────────────────────────────────────

  describe('routes', () => {
    type Ctx = { params: Promise<{ id: string }> };
    let list: (req: NextRequest) => Promise<Response>;
    let refund: (req: NextRequest, ctx: Ctx) => Promise<Response>;
    let rule: {
      GET: (req: NextRequest) => Promise<Response>;
      PATCH: (req: NextRequest) => Promise<Response>;
    };

    beforeAll(async () => {
      if (!process.env.DATABASE_URL) return;
      list = (await import('../../src/app/api/v1/payments/surplus/route')).GET as typeof list;
      refund = (await import('../../src/app/api/v1/payments/surplus/[id]/refund/route')).POST as typeof refund;
      rule = (await import('../../src/app/api/v1/payments/refund-rule/route')) as typeof rule;
    });

    const getList = (cid = communityId) =>
      list(new NextRequest(apiUrl(`/api/v1/payments/surplus?communityId=${cid}`)));
    const postRefund = (id: number, cid = communityId, action = 'refund') =>
      refund(jsonRequest(apiUrl(`/api/v1/payments/surplus/${id}/refund`), 'POST', { communityId: cid, action }), {
        params: Promise.resolve({ id: String(id) }),
      });
    const getRule = () =>
      rule.GET(new NextRequest(apiUrl(`/api/v1/payments/refund-rule?communityId=${communityId}`)));
    const patchRule = (autoRefundDuplicates: boolean, cid = communityId) =>
      rule.PATCH(
        jsonRequest(apiUrl('/api/v1/payments/refund-rule'), 'PATCH', { communityId: cid, autoRefundDuplicates }),
      );
    const dataOf = async <T,>(res: Response) => ((await res.json()) as { data: T }).data;

    it('a manager sees the payment, who paid, which unit, and that it can be refunded', async () => {
      const { row } = await duplicate();
      const res = await getList();
      expect(res.status).toBe(200);
      const body = await dataOf<{ data: Array<Record<string, unknown>> }>(res);
      const item = body.data.find((r) => r['id'] === row.id);
      expect(item).toMatchObject({
        unitId,
        unitLabel: expect.stringContaining(`SUR-${runNumber}`),
        payerName: `owner ${kit.runSuffix}`,
        amountCents: AMOUNT,
        dueDate: '2026-01-15',
        reason: 'duplicate',
        status: 'open',
        paysForCharge: false,
      });
      // Ids that mean something only to Stripe stay on the server.
      for (const key of ['paymentIntentId', 'stripeAccountId', 'stripeRefundId']) {
        expect(item).not.toHaveProperty(key);
      }
    });

    it('says when the payment has become the one that pays for the charge', async () => {
      const { first, row } = await duplicate();
      await finance.processFinanceStripeEvent(stripe.refundEvent(first));
      const body = await dataOf<{ data: Array<Record<string, unknown>> }>(await getList());
      expect(body.data.find((r) => r['id'] === row.id)).toMatchObject({ paysForCharge: true });
    });

    it('a manager refunds through the route', async () => {
      const { row } = await duplicate();
      const res = await postRefund(row.id);
      expect(res.status).toBe(200);
      expect(await dataOf(res)).toMatchObject({ id: row.id, status: 'refunded' });
    });

    it('"check" through the route reads and sends nothing; a request with no action is refused', async () => {
      const { row } = await duplicate();
      expect(await dataOf(await postRefund(row.id, communityId, 'check'))).toMatchObject({ status: 'open' });
      const bare = await refund(
        jsonRequest(apiUrl(`/api/v1/payments/surplus/${row.id}/refund`), 'POST', { communityId }),
        { params: Promise.resolve({ id: String(row.id) }) },
      );
      expect(bare.status).toBe(400);
      expect(stripe.refundRequests).toEqual([]);
    });

    it('a resident can neither see nor refund', async () => {
      const { row } = await duplicate();
      setActorById(kit, users.owner);
      expect((await getList()).status).toBe(403);
      expect((await postRefund(row.id)).status).toBe(403);
      expect((await getRule()).status).toBe(403);
      expect((await patchRule(true)).status).toBe(403);
      expect(stripe.refundRequests).toEqual([]);
    });

    it("another community's root manager reaches nothing here", async () => {
      const { row } = await duplicate();
      setActorById(kit, users.outsider);
      expect((await postRefund(row.id)).status).toBe(403);
      expect((await postRefund(row.id, otherCommunityId)).status).toBe(404);
      expect((await getList()).status).toBe(403);
      expect((await patchRule(true)).status).toBe(403);
      expect(stripe.refundRequests).toEqual([]);
    });

    it('a property manager reads the rule and cannot change it', async () => {
      expect(await dataOf(await getRule())).toEqual({ autoRefundDuplicates: false });
      expect((await patchRule(true)).status).toBe(403);
      expect(await settings.getAutoRefundDuplicates(communityId)).toBe(false);
    });

    it('the root manager turns the rule on and off, and each change is audited', async () => {
      setActorById(kit, users.root);
      expect((await patchRule(true)).status).toBe(200);
      expect(await dataOf(await getRule())).toEqual({ autoRefundDuplicates: true });
      expect((await patchRule(false)).status).toBe(200);
      expect(await settings.getAutoRefundDuplicates(communityId)).toBe(false);
      const table = kit.dbModule.complianceAuditLog;
      const rows = await scoped()
        .selectFrom<{ userId: string; oldValues: unknown; newValues: unknown }>(
          table,
          {},
          and(eq(table.action, 'settings_changed'), eq(table.userId, users.root)),
        )
        .orderBy(desc(table.id));
      expect(rows.slice(0, 2).map((r) => [r.oldValues, r.newValues])).toEqual([
        [{ autoRefundDuplicates: true }, { autoRefundDuplicates: false }],
        [{ autoRefundDuplicates: false }, { autoRefundDuplicates: true }],
      ]);
    });

    it('the rule lives beside the other settings and leaves them alone', async () => {
      await settings.setPastDueRule(communityId, { minCents: 123, minDays: 4 });
      setActorById(kit, users.root);
      await patchRule(true);
      expect(await settings.getPastDueRule(communityId)).toEqual({ minCents: 123, minDays: 4 });
    });

    it('bad input is a 400', async () => {
      setActorById(kit, users.root);
      const res = await rule.PATCH(
        jsonRequest(apiUrl('/api/v1/payments/refund-rule'), 'PATCH', { communityId, autoRefundDuplicates: 'yes' }),
      );
      expect(res.status).toBe(400);
      expect(
        (await refund(jsonRequest(apiUrl('/api/v1/payments/surplus/x/refund'), 'POST', { communityId, action: 'refund' }), {
          params: Promise.resolve({ id: 'x' }),
        })).status,
      ).toBe(400);
    });
  });

  it('events for an association that does not own the payment change nothing', async () => {
    const { second, row } = await duplicate();
    await refundByManager(row.id);
    const failed = stripe.failRefund(stripe.refunds[0]!.id);
    await scoped().update(
      kit.dbModule.stripeConnectedAccounts,
      { stripeAccountId: `acct_other_${kit.runSuffix}` },
      eq(kit.dbModule.stripeConnectedAccounts.communityId, communityId),
    );
    try {
      await finance.processFinanceStripeEvent(failed);
      expect((await rowFor(second)).status).toBe('refunded');
    } finally {
      await scoped().update(
        kit.dbModule.stripeConnectedAccounts,
        { stripeAccountId: account },
        eq(kit.dbModule.stripeConnectedAccounts.communityId, communityId),
      );
    }
  });
});
