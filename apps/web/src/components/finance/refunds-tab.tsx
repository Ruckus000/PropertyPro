'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Section,
  SectionError,
  SectionFirstRun,
  SectionHeader,
} from '@propertypro/ui/components/shared/section';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import {
  needsRefund,
  useReadSurplusPayment,
  useRefundRule,
  useSurplusRefund,
  useSurplusPayments,
  useUpdateRefundRule,
  type SurplusPaymentItem,
} from '@/hooks/use-surplus-payments';
import { formatDateOnly, formatShortDate } from '@/lib/utils/format-date';

const dollars = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);

const remaining = (payment: SurplusPaymentItem) => payment.amountCents - payment.refundedCents;

const STRIPE_LIMIT = 'If it keeps failing, return the money another way.';

/** Why a refund failed, in words a manager can act on. */
function failureText(code: string | null): string {
  switch (code) {
    case 'insufficient_funds':
    case 'balance_insufficient':
      return "The association's Stripe balance was too low to cover it.";
    case 'expired_or_canceled_card':
    case 'lost_or_stolen_card':
      return `The resident's card is no longer active. ${STRIPE_LIMIT}`;
    case 'charge_disputed':
    case 'charge_for_pending_refund_disputed':
      return 'The resident disputed the payment with their bank, which may already be returning it.';
    case 'charge_already_refunded':
      return 'Stripe will not refund this payment again. Return the money another way.';
    case 'not_confirmed':
      return 'Stripe never received the request, so no money moved. You can try again.';
    default:
      return `Stripe or the resident's bank refused it. ${STRIPE_LIMIT}`;
  }
}

function describe(payment: SurplusPaymentItem): {
  kind: StatusGlyphKind;
  word: string;
  detail: string | null;
} {
  if (payment.takenBack) {
    return {
      kind: 'in-progress',
      word: 'Disputed with the bank',
      detail:
        'The resident disputed this payment, and their bank is holding or has returned the money. Do not refund it as well.',
    };
  }
  if (payment.paysForCharge) {
    return {
      kind: 'done',
      word: 'Pays for the charge',
      detail: `${
        payment.status === 'failed' ? 'A refund of this payment did not go through. ' : ''
      }The other payment was refunded or disputed, so this one now covers the charge. Nothing to refund.`,
    };
  }
  switch (payment.status) {
    case 'refunded':
      return {
        kind: 'done',
        word: 'Refunded',
        detail: payment.automatic ? 'Returned by your automatic refund rule.' : null,
      };
    case 'pending':
      return payment.unconfirmed
        ? {
            kind: 'in-progress',
            word: 'Not confirmed by Stripe',
            detail: 'The refund was asked for and Stripe has not answered. It will not be sent twice.',
          }
        : {
            kind: 'in-progress',
            word: 'Refund under way',
            detail: "Waiting for the resident's bank, which can take several business days.",
          };
    case 'failed':
      return { kind: 'overdue', word: 'Refund failed', detail: failureText(payment.failureReason) };
    default:
      return {
        kind: 'attention',
        word: 'Refund due',
        detail:
          payment.refundedCents > 0
            ? `${dollars(payment.refundedCents)} already returned, ${dollars(remaining(payment))} to go.`
            : null,
      };
  }
}

/** What a refund or a check came to, for a screen reader. */
function outcomeSentence(payment: SurplusPaymentItem): string {
  const { word, detail } = describe(payment);
  return `${word}: ${dollars(payment.amountCents)} from ${payment.payerName ?? payment.unitLabel}.${detail ? ` ${detail}` : ''}`;
}

/** "Paid a charge due Jan 15, 2026 that was already paid." */
const story = (payment: SurplusPaymentItem) =>
  `Paid a charge${payment.dueDate ? ` due ${formatDateOnly(payment.dueDate)}` : ''} that ${
    payment.reason === 'duplicate' ? 'was already paid' : 'had been cancelled'
  }.`;

function PaymentRow({
  communityId,
  payment,
  timeZone,
  onRefund,
  onCheckStart,
  onChecked,
  onCheckFailed,
}: {
  communityId: number;
  payment: SurplusPaymentItem;
  timeZone: string;
  onRefund: (opener: HTMLButtonElement) => void;
  onCheckStart: () => void;
  /** `hadFocus`: the manager is still on this row's button, which may be about to go, or has gone. */
  onChecked: (result: SurplusPaymentItem, hadFocus: boolean) => void;
  onCheckFailed: (sentence: string, hadFocus: boolean) => void;
}) {
  // One per row: two rows can be checked at once.
  const check = useSurplusRefund(communityId, 'check');
  const button = useRef<HTMLButtonElement | null>(null);
  const { isError: checkFailed, reset: forgetCheck } = check;
  useEffect(() => {
    // An error is about the refund that was pending, not the next one.
    if (checkFailed && payment.status !== 'pending') forgetCheck();
  }, [checkFailed, forgetCheck, payment.status]);
  const { kind, word, detail } = describe(payment);
  const who = payment.payerName ? `${payment.unitLabel}, ${payment.payerName}` : payment.unitLabel;
  return (
    <li className="cq px-4 py-3">
      <div className="flex flex-col gap-3 cq-sm:flex-row cq-sm:items-start cq-sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-base font-medium text-content">
            {dollars(payment.amountCents)}
            <span className="font-normal text-content-secondary"> from {who}</span>
          </p>
          <p className="text-sm text-content-secondary">
            {story(payment)} Received {formatShortDate(payment.createdAt, timeZone)}.
          </p>
          <StatusGlyph kind={kind} label={word} />
          {detail ? <p className="text-sm text-content-secondary">{detail}</p> : null}
          {check.isError && payment.status === 'pending' ? (
            <p role="alert" className="text-sm text-status-danger">
              {message(check.error)}
            </p>
          ) : null}
        </div>
        <div className="shrink-0">
          {needsRefund(payment) ? (
            <Button
              variant="outline"
              aria-label={`${payment.status === 'failed' ? 'Try again: refund' : 'Refund'} ${dollars(remaining(payment))} to ${who}`}
              onClick={(event) => onRefund(event.currentTarget)}
            >
              {payment.status === 'failed' ? 'Try again' : 'Refund'}
            </Button>
          ) : null}
          {payment.status === 'pending' ? (
            <Button
              ref={button}
              variant="outline"
              // Not `disabled`: that would drop the focus this row hands on below.
              aria-disabled={check.isPending}
              aria-label={`Check with Stripe: refund to ${who}`}
              onClick={() => {
                if (check.isPending) return;
                onCheckStart();
                check.mutate(payment.id, {
                  onSuccess: (result) =>
                    onChecked(result, document.activeElement === (button.current ?? document.body)),
                  onError: (error) =>
                    onCheckFailed(
                      message(error),
                      document.activeElement === (button.current ?? document.body),
                    ),
                });
              }}
            >
              {check.isPending ? 'Checking' : 'Check with Stripe'}
            </Button>
          ) : null}
        </div>
      </div>
    </li>
  );
}

const message = (error: unknown) =>
  error instanceof Error && error.message ? error.message : 'Something went wrong. Please try again.';

function PaymentsToRefund({ communityId, timeZone }: { communityId: number; timeZone: string }) {
  const { data: payments, isPending, isError, refetch } = useSurplusPayments(communityId);
  const refund = useSurplusRefund(communityId, 'refund');
  const readPayment = useReadSurplusPayment(communityId);
  const [asking, setAsking] = useState<SurplusPaymentItem | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const heading = useRef<HTMLDivElement | null>(null);
  // Said once the dialog has closed: while it is open, everything behind it,
  // this region included, is hidden from a screen reader.
  const toSay = useRef<string[]>([]);
  const dialogOpen = useRef(false);
  const [said, setSaid] = useState('');
  // Kept while the dialog closes, so its words do not vanish first.
  const shown = useRef<SurplusPaymentItem | null>(null);
  if (asking) shown.current = asking;

  function say(sentence: string) {
    if (dialogOpen.current) toSay.current.push(sentence);
    else setSaid(sentence);
  }

  const loadError = isError ? (
    <SectionError
      message="We couldn't load the payments to refund. Please try again."
      onRetry={() => void refetch()}
    />
  ) : null;

  let body: React.ReactNode;
  if (payments === undefined && isError) {
    body = loadError;
  } else if (isPending) {
    body = (
      <div role="status" aria-busy="true" className="space-y-2 p-4">
        <span className="sr-only">Loading payments to refund</span>
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  } else if (payments.length === 0) {
    body = isError ? null : (
      <SectionFirstRun
        title="No payments to refund"
        description="If a resident pays a charge twice, or pays one that was cancelled, it appears here and you are notified."
      />
    );
  } else {
    // What needs a person, what is waiting, what is finished; newest first within each.
    const rank = (p: SurplusPaymentItem) => (needsRefund(p) ? 0 : p.status === 'pending' ? 1 : 2);
    const ordered = [...payments].sort((a, b) => rank(a) - rank(b));
    // A refetch that failed keeps the rows it has, and the checks running on them.
    body = (
      <ul className="divide-y divide-edge">
        {ordered.map((payment) => (
          <PaymentRow
            key={payment.id}
            communityId={communityId}
            payment={payment}
            timeZone={timeZone}
            onRefund={(button) => {
              opener.current = button;
              refund.reset();
              setSaid('');
              dialogOpen.current = true;
              setAsking(payment);
            }}
            // Emptied first, or the same answer twice would be said once.
            onCheckStart={() => setSaid('')}
            onCheckFailed={(sentence, hadFocus) => {
              // While the row is pending it shows and announces this itself. Once
              // it has settled, its button and its error are gone.
              if (readPayment(payment.id)?.status === 'pending') return;
              say(sentence);
              if (hadFocus) heading.current?.focus();
            }}
            onChecked={(result, hadFocus) => {
              say(outcomeSentence(result));
              if (hadFocus && result.status !== 'pending') heading.current?.focus();
            }}
          />
        ))}
      </ul>
    );
  }

  const target = asking ?? shown.current;
  return (
    <Section>
      <div ref={heading} tabIndex={-1}>
        <SectionHeader
          title="Payments to refund"
          description="Money received for a charge that was already paid or had been cancelled."
        />
      </div>
      {payments === undefined ? null : loadError}
      {body}
      <p role="status" className="sr-only" data-testid="refund-announcement">
        {said}
      </p>

      <AlertDialog
        open={asking !== null}
        onOpenChange={(open) => {
          if (!open && !refund.isPending) setAsking(null);
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            // The button is gone once the refund went through.
            (opener.current?.isConnected ? opener.current : heading.current)?.focus();
            dialogOpen.current = false;
            if (toSay.current.length > 0) setSaid(toSay.current.join(' '));
            toSay.current = [];
          }}
        >
          {target ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  Refund {dollars(remaining(target))} to {target.payerName ?? target.unitLabel}?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  It goes back in full to the card or bank account it came from. Stripe keeps its
                  processing fee{target.stripeFeeCents !== null ? ` of ${dollars(target.stripeFeeCents)}` : ''},
                  which the association pays. Any PropertyPro fee is returned to the association.
                  This can&apos;t be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              {refund.isError ? (
                <p role="alert" className="text-sm text-status-danger">
                  {message(refund.error)}
                </p>
              ) : null}
              <AlertDialogFooter>
                <AlertDialogCancel disabled={refund.isPending}>
                  {refund.isError ? 'Close' : 'Not now'}
                </AlertDialogCancel>
                {refund.isError ? null : (
                  <Button
                    disabled={refund.isPending}
                    onClick={() =>
                      refund.mutate(target.id, {
                        onSuccess: (result) => {
                          say(outcomeSentence(result));
                          setAsking(null);
                        },
                      })
                    }
                  >
                    {refund.isPending ? 'Refunding' : `Refund ${dollars(remaining(target))}`}
                  </Button>
                )}
              </AlertDialogFooter>
            </>
          ) : null}
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}

function AutomaticRefunds({ communityId, canChange }: { communityId: number; canChange: boolean }) {
  const { data: rule, isPending, isError, refetch } = useRefundRule(communityId);
  const update = useUpdateRefundRule(communityId);
  const [asking, setAsking] = useState(false);
  const toggle = useRef<HTMLButtonElement | null>(null);

  let body: React.ReactNode;
  if (isError) {
    body = (
      <SectionError
        message="We couldn't load the automatic refund rule. Please try again."
        onRetry={() => void refetch()}
      />
    );
  } else if (isPending) {
    body = (
      <div role="status" aria-busy="true" className="p-4">
        <span className="sr-only">Loading the automatic refund rule</span>
        <Skeleton className="h-12 w-full" />
      </div>
    );
  } else {
    const on = rule.autoRefundDuplicates;
    body = (
      <div className="flex items-start justify-between gap-3 p-4">
        <div className="min-w-0 space-y-1">
          <Label htmlFor="auto-refund-duplicates" className="text-base">
            Refund duplicate payments automatically
          </Label>
          <p id="auto-refund-hint" className="text-sm text-content-secondary">
            {on
              ? 'On. When a charge that is already paid is paid again, the second payment is returned in full and you are told.'
              : 'Off. Each duplicate waits here for a manager.'}{' '}
            Payments for cancelled charges always wait for a manager.
            {canChange ? '' : ' Only the root manager can change this.'}
          </p>
        </div>
        <span className="inline-flex min-h-11 shrink-0 items-center md:min-h-0">
          <Switch
            id="auto-refund-duplicates"
            ref={toggle}
            checked={on}
            disabled={!canChange}
            aria-describedby="auto-refund-hint"
            onCheckedChange={() => {
              update.reset();
              setAsking(true);
            }}
          />
        </span>

        <AlertDialog
          open={asking}
          onOpenChange={(open) => {
            if (!open && !update.isPending) setAsking(false);
          }}
        >
          <AlertDialogContent
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              toggle.current?.focus();
            }}
          >
            <AlertDialogHeader>
              <AlertDialogTitle>
                {on ? 'Turn off automatic refunds?' : 'Turn on automatic refunds?'}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {on
                  ? 'Duplicates recorded from now on will wait here for a manager. A refund already sent is not affected.'
                  : "Duplicates recorded from now on will be refunded in full without anyone reviewing them. Ones already listed are not affected. The association pays Stripe's processing fee on each. A resident can still dispute a payment with their bank after it was refunded (bank payments for up to 60 days, cards for longer), which can pay them twice."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            {update.isError ? (
              <p role="alert" className="text-sm text-status-danger">
                {message(update.error)}
              </p>
            ) : null}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={update.isPending}>Not now</AlertDialogCancel>
              <Button
                disabled={update.isPending}
                onClick={() => update.mutate(!on, { onSuccess: () => setAsking(false) })}
              >
                {on ? 'Turn off' : 'Turn on'}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    );
  }

  return (
    <Section>
      <SectionHeader title="Automatic refunds" />
      {body}
    </Section>
  );
}

/** The Payments page's Refunds view. Managers only. */
export function RefundsTab({
  communityId,
  userRole,
  timeZone,
}: {
  communityId: number;
  userRole: string;
  /** The community's IANA time zone; payments are dated by it. */
  timeZone: string;
}) {
  return (
    <div className="space-y-5">
      <PaymentsToRefund communityId={communityId} timeZone={timeZone} />
      <AutomaticRefunds communityId={communityId} canChange={userRole === 'root_manager'} />
    </div>
  );
}
