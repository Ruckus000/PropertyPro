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
}

interface FakeCharge {
  id: string;
  amount: number;
  amount_refunded: number;
  payment_intent: string;
}

/** What stripe-node throws when it gets no answer in time. */
class FakeStripeConnectionError extends Error {
  readonly type = 'StripeConnectionError';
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
  readonly calls: string[] = [];
  /** Which calls get no answer: Stripe is slow, down or rate limiting. */
  isDown: (method: 'create' | 'retrieve' | 'cancel', id?: string) => boolean = () => false;
  /** Awaited inside every `create`, so a test can hold two calls at the same point. */
  beforeCreate: () => Promise<void> = async () => {};
  /** Awaited by every `retrieve` that answers. */
  beforeRetrieve: () => Promise<void> = async () => {};
  /** Runs just before a `cancel` takes effect: the browser winning the race. */
  beforeCancel: (id: string) => void = () => {};
  private sequence = 0;

  constructor(
    private readonly runSuffix: string,
    readonly account: string,
  ) {}

  /** What `getStripeClient()` returns. */
  get client(): Stripe {
    const answer = (method: 'create' | 'retrieve' | 'cancel', id?: string) => {
      this.calls.push(method);
      if (this.isDown(method, id)) throw new FakeStripeConnectionError('Request timed out');
    };
    const requireAccount = (options?: { stripeAccount?: string }) => {
      if (options?.stripeAccount !== this.account) {
        throw new FakeStripeError('resource_missing', 'No such payment_intent');
      }
    };
    return {
      paymentIntents: {
        create: async (
          params: { amount: number; currency: string; metadata: Record<string, string> },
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
          await this.beforeRetrieve();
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

  /** A fresh `payment_intent.succeeded` event (a new event id each call). */
  succeededEvent(id: string): Stripe.Event {
    return this.event('payment_intent.succeeded', { object: { ...this.intent(id) } });
  }

  /** Refunds the whole charge, or part of it, and returns the event Stripe would send. */
  refundEvent(id: string, amount?: number): Stripe.Event {
    const charge = this.charges.get(this.intent(id).latest_charge ?? '');
    if (!charge) throw new Error(`Intent ${id} has no charge to refund`);
    const before = charge.amount_refunded;
    charge.amount_refunded = amount === undefined ? charge.amount : before + amount;
    return this.event('charge.refunded', {
      object: { ...charge },
      previous_attributes: { amount_refunded: before },
    });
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
