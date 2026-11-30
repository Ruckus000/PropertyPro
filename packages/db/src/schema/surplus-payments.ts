/**
 * Payments that paid for nothing (the charge was already paid, or cancelled),
 * and the refund of each.
 *
 * The money is on the ledger; this row is the work left to do about it. Status
 * is what Stripe last said about the refund:
 *
 *   open      not refunded
 *   pending   a refund was asked for. `stripe_refund_id` null = Stripe has not
 *             confirmed it took the request; set = the bank has it
 *   refunded  Stripe says it went through (and can still say it failed later)
 *   failed    Stripe refused it, or the bank sent it back. Can be tried again
 */
import {
  bigint,
  bigserial,
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { communities } from './communities';
import { units } from './units';
import { users } from './users';

export const SURPLUS_PAYMENT_STATUSES = ['open', 'pending', 'refunded', 'failed'] as const;
export type SurplusPaymentStatus = (typeof SURPLUS_PAYMENT_STATUSES)[number];
export const SURPLUS_REASONS = ['duplicate', 'charge_cancelled'] as const;
export type SurplusReason = (typeof SURPLUS_REASONS)[number];

export const surplusPayments = pgTable(
  'surplus_payments',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    communityId: bigint('community_id', { mode: 'number' })
      .notNull()
      .references(() => communities.id, { onDelete: 'cascade' }),
    unitId: bigint('unit_id', { mode: 'number' })
      .notNull()
      .references(() => units.id, { onDelete: 'cascade' }),
    payableType: text('payable_type', {
      enum: ['assessment_line_item', 'rent_obligation'],
    }).notNull(),
    payableId: bigint('payable_id', { mode: 'number' }).notNull(),
    paymentIntentId: text('payment_intent_id').notNull(),
    /** The connected account that took the money, so the one that gives it back. Null: the platform's own. */
    stripeAccountId: text('stripe_account_id'),
    payerUserId: uuid('payer_user_id').references(() => users.id, { onDelete: 'set null' }),
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
    /** Given back so far, by any refund that has not failed. */
    refundedCents: bigint('refunded_cents', { mode: 'number' }).notNull().default(0),
    /** What Stripe charged to take the payment, when known. It does not come back with a refund. */
    stripeFeeCents: bigint('stripe_fee_cents', { mode: 'number' }),
    reason: text('reason', { enum: SURPLUS_REASONS }).notNull(),
    status: text('status', { enum: SURPLUS_PAYMENT_STATUSES }).notNull().default('open'),
    /** The automatic rule was on when this was recorded. Never set afterwards. */
    autoRefund: boolean('auto_refund').notNull().default(false),
    /** Counts requests, and is part of each one's Stripe idempotency key. */
    attempt: integer('attempt').notNull().default(0),
    stripeRefundId: text('stripe_refund_id'),
    failureReason: text('failure_reason'),
    requestedAt: timestamp('requested_at', { withTimezone: true }),
    /** Null for a refund the automatic rule, or Stripe's own dashboard, started. */
    requestedByUserId: uuid('requested_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('surplus_payments_community_intent_uq').on(table.communityId, table.paymentIntentId),
    index('surplus_payments_unit_idx').on(table.unitId),
    index('surplus_payments_payable_idx').on(table.communityId, table.payableType, table.payableId),
    check(
      'surplus_payments_payable_type_check',
      sql`${table.payableType} in ('assessment_line_item', 'rent_obligation')`,
    ),
    check('surplus_payments_reason_check', sql`${table.reason} in ('duplicate', 'charge_cancelled')`),
    check(
      'surplus_payments_status_check',
      sql`${table.status} in ('open', 'pending', 'refunded', 'failed')`,
    ),
    check('surplus_payments_amount_check', sql`${table.amountCents} > 0`),
  ],
);

export type SurplusPayment = typeof surplusPayments.$inferSelect;
