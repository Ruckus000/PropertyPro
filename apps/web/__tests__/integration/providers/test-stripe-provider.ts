/**
 * A stateful, in-memory stand-in for the parts of Stripe the payment path uses.
 * Nothing here opens a socket.
 *
 * It keeps Stripe's own state rules, because the double-payment tests depend on
 * them: a PaymentIntent can be charged once, a canceled one can never be
 * charged, and one that has succeeded cannot be canceled. `confirm*` stands in
 * for the resident's browser; it needs only the client secret the server handed
 * out, exactly like Stripe.js.
 */
import type Stripe from 'stripe';

interface FakeIntent {
  id: string;
  client_secret: string;
  amount: number;
  amount_received: number;
  currency: string;
  status: Stripe.PaymentIntent.Status;
  metadata: Record<string, string>;
  latest_charge: string | null;
  application_fee_amount: number | null;
}

interface FakeCharge {
  id: string;
  amount: number;
  amount_refunded: number;
  payment_intent: string;
  disputed: boolean;
  application_fee_amount: number | null;
}

export interface FakeRefund {
  id: string;
  object: 'refund';
  amount: number;
  charge: string;
  payment_intent: string;
  status: 'pending' | 'succeeded' | 'failed';
  failure_reason: string | null;
  metadata: Record<string, string>;
  created: number;
  /** Its charge's `amount_refunded` before and after, for `charge.refunded`. */
  before: number;
  after: number;
}

type StripeCall = 'create' | 'retrieve' | 'cancel' | 'refund' | 'listRefunds' | 'account';

/** What stripe-node throws when it gets no answer in time. */
class FakeStripeConnectionError extends Error {
  readonly type = 'StripeConnectionError';
}

/** Two requests with one idempotency key in flight at once. */
class FakeStripeIdempotencyError extends Error {
  readonly type = 'StripeIdempotencyError';
  readonly code = 'idempotency_key_in_use';
}

class FakeStripeError extends Error {
  readonly type = 'StripeInvalidRequestError';
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const CANCELABLE: readonly string[] = [
  'requires_payment_method',
  'requires_confirmation',
  'requires_action',
];

export class StripePaymentsDouble {
  readonly intents = new Map<string, FakeIntent>();
  readonly charges = new Map<string, FakeCharge>();
  readonly refunds: FakeRefund[] = [];
  private readonly disputes = new Map<string, Record<string, unknown>>();
  readonly calls: string[] = [];
  /** Every refund request that reached Stripe, with its key. */
  readonly refundRequests: Array<{ key: string | undefined; params: Record<string, unknown> }> = [];
  /** What a refund is when Stripe accepts it: a card's is done at once, a bank's is not. */
  refundStatus: 'succeeded' | 'pending' = 'succeeded';
  /** Stripe's answer to a refund request, when it is a refusal. */
  refuseRefund: { code: string; message: string } | null = null;
  /** The refund is made, but the answer never arrives. */
  loseRefundAnswer = false;
  /** Awaited before, and after, a list of refunds is read. */
  beforeListRefunds: () => Promise<void> = async () => {};
  afterListRefunds: () => Promise<void> = async () => {};
  /** Awaited inside every refund request, before it takes effect. */
  beforeRefund: () => Promise<void> = async () => {};
  private readonly idempotent = new Map<string, FakeRefund | 'running'>();
  /** Which calls get no answer: Stripe is slow, down or rate limiting. */
  isDown: (method: StripeCall, id?: string) => boolean = () => false;
  /** What Stripe says about the connected account when it is read. */
  accountFlags = { details_submitted: true, charges_enabled: true, payouts_enabled: true };
  /** Awaited inside every `create`, so a test can hold two calls at the same point. */
  beforeCreate: () => Promise<void> = async () => {};
  /** Awaited by every `retrieve` that answers. */
  beforeRetrieve: (id: string) => Promise<void> = async () => {};
  /** Runs just before a `cancel` takes effect: the browser winning the race. */
  beforeCancel: (id: string) => void = () => {};
  private sequence = 0;

  constructor(
    private readonly runSuffix: string,
    readonly account: string,
  ) {}

  /** What `getStripeClient()` returns. */
  get client(): Stripe {
    const answer = (method: StripeCall, id?: string) => {
      this.calls.push(method);
      if (this.isDown(method, id)) throw new FakeStripeConnectionError('Request timed out');
    };
    const requireAccount = (options?: { stripeAccount?: string }) => {
      if (options?.stripeAccount !== this.account) {
        throw new FakeStripeError('resource_missing', 'No such payment_intent');
      }
    };
    return {
      accounts: {
        retrieve: async (id: string) => {
          this.calls.push('account');
          if (this.isDown('account', id)) throw new FakeStripeConnectionError('Request timed out');
          if (id !== this.account) throw new FakeStripeError('resource_missing', 'No such account');
          return { id, ...this.accountFlags };
        },
      },
      paymentIntents: {
        create: async (
          params: {
            amount: number;
            currency: string;
            metadata: Record<string, string>;
            application_fee_amount?: number;
          },
          options?: { stripeAccount?: string },
        ) => {
          requireAccount(options);
          answer('create');
          await this.beforeCreate();
          const id = `pi_${this.runSuffix}_${++this.sequence}`;
          this.intents.set(id, {
            id,
            client_secret: `${id}_secret`,
            amount: params.amount,
            amount_received: 0,
            currency: params.currency,
            status: 'requires_payment_method',
            metadata: { ...params.metadata },
            latest_charge: null,
            application_fee_amount: params.application_fee_amount ?? null,
          });
          return { ...this.intent(id) };
        },
        retrieve: async (
          id: string,
          params?: { expand?: string[] },
          options?: { stripeAccount?: string },
        ) => {
          requireAccount(options);
          answer('retrieve', id);
          await this.beforeRetrieve(id);
          const intent = this.intent(id);
          return {
            ...intent,
            latest_charge:
              params?.expand?.includes('latest_charge') && intent.latest_charge
                ? { ...this.charges.get(intent.latest_charge)! }
                : intent.latest_charge,
          };
        },
        cancel: async (id: string, _params?: unknown, options?: { stripeAccount?: string }) => {
          requireAccount(options);
          answer('cancel', id);
          this.beforeCancel(id);
          const intent = this.intent(id);
          if (!CANCELABLE.includes(intent.status)) {
            throw new FakeStripeError(
              'payment_intent_unexpected_state',
              `You cannot cancel this PaymentIntent because it has a status of ${intent.status}.`,
            );
          }
          intent.status = 'canceled';
          return { ...intent };
        },
      },
      charges: {
        retrieve: async (
          id: string,
          params?: { expand?: string[] },
          options?: { stripeAccount?: string },
        ) => {
          requireAccount(options);
          const charge = this.charges.get(id);
          if (!charge) throw new FakeStripeError('resource_missing', 'No such charge');
          return {
            ...charge,
            payment_intent: params?.expand?.includes('payment_intent')
              ? { ...this.intent(charge.payment_intent) }
              : charge.payment_intent,
          };
        },
      },
      disputes: {
        retrieve: async (id: string, _params?: unknown, options?: { stripeAccount?: string }) => {
          requireAccount(options);
          return { ...this.disputes.get(id)! };
        },
        list: async (params: { payment_intent: string }, options?: { stripeAccount?: string }) => {
          requireAccount(options);
          const charge = this.chargeOf(params.payment_intent).id;
          const data = [...this.disputes.values()].filter((d) => d['charge'] === charge);
          return { data: data.map((d) => ({ ...d })), has_more: false };
        },
      },
      refunds: {
        list: async (params: { payment_intent: string }, options?: { stripeAccount?: string }) => {
          requireAccount(options);
          answer('listRefunds', params.payment_intent);
          await this.beforeListRefunds();
          // Newest first, as Stripe lists.
          const data = this.refunds
            .filter((r) => r.payment_intent === params.payment_intent)
            .map((r) => ({ ...r }))
            .reverse();
          await this.afterListRefunds();
          return { data, has_more: false };
        },
        create: async (
          params: {
            payment_intent: string;
            refund_application_fee?: boolean;
            metadata?: Record<string, string>;
          },
          options?: { stripeAccount?: string; idempotencyKey?: string },
        ) => {
          requireAccount(options);
          answer('refund', params.payment_intent);
          const key = options?.idempotencyKey;
          this.refundRequests.push({ key, params: { ...params } });
          const earlier = key ? this.idempotent.get(key) : undefined;
          if (earlier === 'running') throw new FakeStripeIdempotencyError('Key in use');
          if (earlier) return { ...earlier };
          if (key) this.idempotent.set(key, 'running');
          try {
            await this.beforeRefund();
            if (this.refuseRefund) {
              throw new FakeStripeError(this.refuseRefund.code, this.refuseRefund.message);
            }
            const charge = this.chargeOf(params.payment_intent);
            if (charge.disputed) throw new FakeStripeError('charge_disputed', 'Charge is disputed.');
            if (params.refund_application_fee && !charge.application_fee_amount) {
              throw new FakeStripeError('parameter_invalid', 'The charge has no application fee.');
            }
            const refund = this.makeRefund(params.payment_intent, undefined, this.refundStatus, params.metadata);
            if (key) this.idempotent.set(key, refund);
            if (this.loseRefundAnswer) throw new FakeStripeConnectionError('Request timed out');
            return { ...refund };
          } finally {
            if (key && this.idempotent.get(key) === 'running') this.idempotent.delete(key);
          }
        },
      },
    } as unknown as Stripe;
  }

  intent(id: string): FakeIntent {
    const intent = this.intents.get(id);
    if (!intent) throw new FakeStripeError('resource_missing', `No such payment_intent: ${id}`);
    return intent;
  }

  private bySecret(clientSecret: string): FakeIntent {
    const intent = this.intent(clientSecret.replace(/_secret$/, ''));
    if (!CANCELABLE.includes(intent.status)) {
      throw new FakeStripeError(
        'payment_intent_unexpected_state',
        `This PaymentIntent's status is ${intent.status}.`,
      );
    }
    return intent;
  }

  /** The resident submits a card: it settles at once. Throws as Stripe.js would. */
  confirmCard(clientSecret: string): string {
    const intent = this.bySecret(clientSecret);
    this.settle(intent.id);
    return intent.id;
  }

  /** The resident submits a bank account: the debit is now clearing. */
  confirmBank(clientSecret: string): string {
    const intent = this.bySecret(clientSecret);
    intent.status = 'processing';
    return intent.id;
  }

  /** The charge behind an intent succeeds (card, or a bank debit that cleared). */
  settle(id: string): void {
    const intent = this.intent(id);
    const chargeId = `ch_${id}`;
    this.charges.set(chargeId, {
      id: chargeId,
      amount: intent.amount,
      amount_refunded: 0,
      payment_intent: id,
      disputed: false,
      application_fee_amount: intent.application_fee_amount,
    });
    intent.status = 'succeeded';
    intent.amount_received = intent.amount;
    intent.latest_charge = chargeId;
  }

  /** The bank refuses the debit. Stripe reopens the same intent. */
  failBank(id: string): void {
    this.intent(id).status = 'requires_payment_method';
  }

  private event(type: string, data: Record<string, unknown>): Stripe.Event {
    return {
      id: `evt_${this.runSuffix}_${++this.sequence}`,
      type,
      created: Math.floor(Date.now() / 1000),
      object: 'event',
      account: this.account,
      data,
    } as unknown as Stripe.Event;
  }

  /**
   * A fresh `payment_intent.payment_failed` event. A bank debit that comes back
   * carries `us_bank_account`; a declined card carries `card`. `attempt` names
   * the failed charge, so two failures of one intent are told apart.
   */
  failedEvent(
    id: string,
    { method = 'us_bank_account', code = 'insufficient_funds', attempt = 1, charged = true }: {
      method?: 'us_bank_account' | 'card';
      code?: string;
      attempt?: number;
      /** False for a failure before any debit was made (in the form, or bank verification). */
      charged?: boolean;
    } = {},
  ): Stripe.Event {
    return this.event('payment_intent.payment_failed', {
      object: {
        ...this.intent(id),
        // As Stripe sends a bank debit's failure (checked in test mode): the failed
        // charge is `latest_charge`, and `last_payment_error.charge` is empty.
        latest_charge: charged ? `py_${id}_failed_${attempt}` : null,
        last_payment_error: {
          type: 'card_error',
          code,
          payment_method: { id: `pm_${id}`, type: method },
        },
      },
    });
  }

  /** A fresh `payment_intent.succeeded` event (a new event id each call). */
  succeededEvent(id: string): Stripe.Event {
    return this.event('payment_intent.succeeded', { object: { ...this.intent(id) } });
  }

  chargeOf(intentId: string): FakeCharge {
    const charge = this.charges.get(this.intent(intentId).latest_charge ?? '');
    if (!charge) throw new Error(`Intent ${intentId} has no charge`);
    return charge;
  }

  private makeRefund(
    intentId: string,
    amount: number | undefined,
    status: FakeRefund['status'],
    metadata: Record<string, string> = {},
  ): FakeRefund {
    const charge = this.chargeOf(intentId);
    const before = charge.amount_refunded;
    const cents = amount ?? charge.amount - before;
    if (cents <= 0 || before + cents > charge.amount) {
      throw new FakeStripeError('charge_already_refunded', 'Charge has already been refunded.');
    }
    charge.amount_refunded = before + cents;
    const refund: FakeRefund = {
      id: `re_${this.runSuffix}_${++this.sequence}`,
      object: 'refund',
      amount: cents,
      charge: charge.id,
      payment_intent: intentId,
      status,
      failure_reason: null,
      metadata: { ...metadata },
      created: this.sequence,
      before,
      after: charge.amount_refunded,
    };
    this.refunds.push(refund);
    return refund;
  }

  /** Refunds from Stripe's own dashboard, whole or in part. Returns the event Stripe would send. */
  refundEvent(id: string, amount?: number): Stripe.Event {
    return this.chargeRefundedEvent(this.makeRefund(id, amount, 'succeeded').id);
  }

  refund(id: string): FakeRefund {
    const refund = this.refunds.find((r) => r.id === id);
    if (!refund) throw new Error(`No refund ${id}`);
    return refund;
  }

  /** `charge.refunded` for one refund, as it stood when that refund was made. */
  chargeRefundedEvent(refundId: string): Stripe.Event {
    const refund = this.refund(refundId);
    return this.event('charge.refunded', {
      object: { ...this.charges.get(refund.charge)!, amount_refunded: refund.after },
      previous_attributes: { amount_refunded: refund.before },
    });
  }

  /** The bank took the refund. */
  settleRefund(refundId: string): Stripe.Event {
    const refund = this.refund(refundId);
    refund.status = 'succeeded';
    return this.event('refund.updated', { object: { ...refund } });
  }

  /** The bank sent the refund back. Stripe can report this even after `succeeded`. */
  failRefund(refundId: string, reason = 'expired_or_canceled_card'): Stripe.Event {
    const refund = this.refund(refundId);
    refund.status = 'failed';
    refund.failure_reason = reason;
    this.charges.get(refund.charge)!.amount_refunded -= refund.amount;
    return this.event('refund.failed', { object: { ...refund } });
  }

  disputeEvent(intentId: string, type: 'created' | 'closed' = 'created', status = 'needs_response'): Stripe.Event {
    const charge = this.chargeOf(intentId);
    charge.disputed = true;
    const dispute = {
      id: `dp_${intentId}`, amount: charge.amount, charge: charge.id, reason: 'fraudulent', status,
    };
    // Stripe leaves `disputed` true on the charge whatever the outcome.
    this.disputes.set(dispute.id, dispute);
    return this.event(`charge.dispute.${type}`, { object: { ...dispute } });
  }

  /** Everything the association's account actually took, in cents. */
  get collectedCents(): number {
    return [...this.charges.values()].reduce((sum, c) => sum + c.amount - c.amount_refunded, 0);
  }
}

let installed: StripePaymentsDouble | null = null;

/** Serve `getStripeClient()` from this double until `clearTestStripe`. */
export function installTestStripe(double: StripePaymentsDouble): void {
  installed = double;
}

export function clearTestStripe(): void {
  installed = null;
}

/** Null when no double is installed, and the real `getStripeClient` should answer. */
export function getTestStripeClient(): Stripe | null {
  return installed?.client ?? null;
}
