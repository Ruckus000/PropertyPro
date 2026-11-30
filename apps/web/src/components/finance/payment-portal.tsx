'use client';

import { useRef, useState, type ComponentProps, type MouseEvent, type Ref } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { Download } from 'lucide-react';
import type { PaymentDialog as PaymentDialogComponent } from './payment-dialog';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { PaymentFeePolicy } from '@propertypro/shared';
import { AlertBanner } from '@/components/shared/alert-banner';
import { EmptyState } from '@/components/shared/empty-state';
import { PropScene } from '@propertypro/ui';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Section, SectionFooter } from '@propertypro/ui/components/shared/section';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import { isNoUnitAssociationError } from '@/lib/units/no-unit-association';
import { formatDateOnly, formatShortDate } from '@/lib/utils/format-date';
import {
  usePaymentStatement,
  usePaymentFeePolicy,
  type PaymentPortalMode,
} from '@/hooks/use-payment-portal';

export type { PaymentPortalMode };

// Both render inside the Make Payment dialog, in place of the form.
function PaymentDialogLoading() {
  return (
    <>
      <p role="status">Loading payment form…</p>
      <DialogClose asChild>
        <Button type="button" variant="outline" className="justify-self-start">Cancel</Button>
      </DialogClose>
    </>
  );
}

function PaymentDialogLoadFailed() {
  return (
    <>
      <p role="alert">
        We couldn&apos;t load the payment form, so no payment was started. Refresh the page and try again.
      </p>
      <DialogClose asChild>
        <Button type="button" variant="outline" className="justify-self-start">Close</Button>
      </DialogClose>
    </>
  );
}

// Only a resident who taps Pay Now ever needs Stripe's bundle, so the dialog
// (and loadStripe with it) loads on demand and never on the server. A chunk that
// fails to download must not reject: React.lazy would throw it to the app-wide
// error page. React.lazy keeps the result, hence "refresh" rather than a retry.
const PaymentDialog = dynamic<ComponentProps<typeof PaymentDialogComponent>>(
  () => import('./payment-dialog').then((m) => m.PaymentDialog, () => PaymentDialogLoadFailed),
  { ssr: false, loading: PaymentDialogLoading },
);

/** Warm the dialog chunk when a resident reaches for Pay Now. Best effort: a failure shows on click. */
function preloadPaymentDialog() {
  import('./payment-dialog').catch(() => {});
}

/* ─────── Types ─────── */

type LineItemStatus = 'pending' | 'partially_paid' | 'paid' | 'overdue' | 'waived';

interface UnitLineItem {
  id: number;
  assessmentId: number | null;
  unitId: number;
  amountCents: number;
  dueDate: string;
  status: LineItemStatus;
  paidAt: string | null;
  paymentIntentId: string | null;
  lateFeeCents: number;
  /** A payment for this charge is clearing at Stripe. Unit statements only. */
  paymentProcessing?: boolean;
}

interface CommunityLineItem extends UnitLineItem {
  unitNumber: string;
  /** "Unit 1B" / "Bldg A • Unit 1B" from the community statement. */
  unitLabel?: string;
}

type LineItem = UnitLineItem | CommunityLineItem;

/** The subset of a community's contact columns this component renders. */
export interface PaymentPortalContact {
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
}

interface PaymentPortalProps {
  communityId: number;
  userRole: string;
  /** Defaults to `'unit'` for backwards compatibility. */
  mode?: PaymentPortalMode;
  /** Required for non-owner roles; owners' unitId is resolved server-side. */
  unitId?: number;
  actorUnits?: Array<{ id: number; label: string }>;
  requiresExplicitUnitSelection?: boolean;
  /**
   * Per-community `assessmentPaymentsEnabled` legal gate. When false the balance
   * and history stay fully visible and only the CHARGE affordance disappears — a
   * resident must still be able to see what they owe and how it was computed.
   * The server guard in api/v1/payments/create-intent is authoritative.
   *
   * REQUIRED, deliberately. An optional prop defaulting to `false` would be
   * fail-closed but silent — a future caller that forgets it would lose the Pay
   * button with no compile error, which is how a defaulted-to-disabled prop once
   * killed Publish for every PM in production. Making it required forces every
   * call site to state its intent.
   * See docs/audits/2026-08-09-legal-risk-audit.md F-15.
   */
  paymentsEnabled: boolean;
  /**
   * The community's management contact, for the offline-payment guidance shown
   * when `paymentsEnabled` is false. Structurally compatible with
   * `CommunityContact` from `@/lib/services/community-contact-service`, but
   * declared locally ON PURPOSE: that module imports `@propertypro/db`, and a
   * client component importing it — even for a type — pulls drizzle into the
   * bundle and throws `Missing DATABASE_URL` at module load.
   *
   * OPTIONAL, unlike `paymentsEnabled` above, and the difference is deliberate.
   * A forgotten gate prop silently removes a capability; a forgotten contact
   * prop degrades to correct generic copy ("your management team"). The
   * argument for making the gate required does not transfer to a field whose
   * absence is a normal state — most communities have no contact configured.
   */
  managementContact?: PaymentPortalContact | null;
}

/* ─────── Helpers ─────── */

function formatCents(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(cents / 100);
}

/** @deprecated Use formatDateOnly from @/lib/utils/format-date */
const formatDate = formatDateOnly;

const STATUS_KIND: Record<LineItemStatus, StatusGlyphKind> = {
  pending: 'not-started',
  partially_paid: 'in-progress',
  overdue: 'overdue',
  paid: 'done',
  waived: 'not-started',
};

function formatStatusLabel(status: LineItemStatus): string {
  if (status === 'partially_paid') {
    return 'Partially paid';
  }
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function LineItemStatusGlyph({ status }: { status: LineItemStatus }) {
  return <StatusGlyph kind={STATUS_KIND[status]} label={formatStatusLabel(status)} />;
}

/**
 * Guidance shown to a resident who owes money in a community where online
 * payments are switched off.
 *
 * Until now that resident saw a balance, a due date and a late-fee column with
 * no Pay button and no explanation — a dead end that reads as a broken page.
 * The rest of the platform already knows payments are off: the charge route
 * 403s, and `applyLateFees` refuses to accrue a penalty "while the platform
 * gives the resident no way to pay" (assessment-automation-service.ts). The
 * resident was the only party not told.
 *
 * Deliberately does NOT name an offline payment method. PropertyPro does not
 * know whether an association takes a check, an ACH transfer or a lockbox
 * coupon, and inventing one would send people to the wrong place. It names the
 * people who do know.
 *
 * See docs/audits/2026-08-09-legal-risk-audit.md F-15.
 */
function OfflinePaymentGuidance({
  communityId,
  contact,
}: {
  communityId: number;
  contact: PaymentPortalContact | null;
}) {
  const email = contact?.contactEmail ?? null;
  const phone = contact?.contactPhone ?? null;
  // `contact_phone` is free text from an admin form, so a `tel:` href is only
  // safe once it is reduced to dialable characters. Empty after stripping
  // (someone typed "call the office") means render it as text, not a link.
  const dialable = phone ? phone.replace(/[^\d+]/g, '') : '';
  const who = contact?.contactName ?? 'your management team';

  return (
    <AlertBanner
      status="info"
      variant="subtle"
      title="Online payments aren't available for this community."
      description={
        <>
          <span>
            Contact {who} to arrange payment.
          </span>
          {(email || phone) && (
            <span className="mt-1 block">
              {email && (
                <a className="underline underline-offset-2" href={`mailto:${email}`}>
                  {email}
                </a>
              )}
              {email && phone && <span aria-hidden="true"> · </span>}
              {phone
                && (dialable
                  ? (
                    <a className="underline underline-offset-2" href={`tel:${dialable}`}>
                      {phone}
                    </a>
                  )
                  : <span>{phone}</span>)}
            </span>
          )}
        </>
      }
      action={
        <Link
          href={`/help/contact?communityId=${communityId}`}
          className="inline-flex min-h-10 shrink-0 items-center rounded-md border border-status-info-border bg-surface-card px-3 py-2 text-xs font-medium text-content-secondary hover:bg-surface-hover"
        >
          Management contact
        </Link>
      }
    />
  );
}

/* ─────── Component ─────── */

export function PaymentPortal({
  communityId,
  userRole,
  mode = 'unit',
  unitId,
  actorUnits = [],
  requiresExplicitUnitSelection = false,
  paymentsEnabled,
  managementContact = null,
}: PaymentPortalProps) {
  void userRole;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [payingLineItem, setPayingLineItem] = useState<UnitLineItem | null>(null);
  // The dialog has no Radix trigger, so without this focus falls to <body> on close.
  // Null once a payment went through: the refetch takes that row and its Pay Now away.
  const openerRef = useRef<HTMLElement | null>(null);
  const upcomingTabRef = useRef<HTMLButtonElement | null>(null);
  const submittingRef = useRef(false);
  const [activeTab, setActiveTab] = useState<'upcoming' | 'history'>('upcoming');
  const hasMultipleUnits = actorUnits.length > 1;
  const canLoadData = mode === 'community' || !requiresExplicitUnitSelection;
  const showUnitColumn = mode === 'community';
  const canPay = mode === 'unit' && paymentsEnabled;

  const { data, isPending, isError, error, refetch } = usePaymentStatement(communityId, mode, unitId, {
    enabled: canLoadData,
  });

  const { data: feePolicy } = usePaymentFeePolicy(communityId);

  const openPayment = (item: UnitLineItem, event: MouseEvent<HTMLElement>) => {
    openerRef.current = event.currentTarget;
    submittingRef.current = false;
    setPayingLineItem(item);
  };

  const handleUnitChange = (nextUnitId: number) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('unitId', String(nextUnitId));
    router.replace(`${pathname}?${params.toString()}`);
  };

  if (requiresExplicitUnitSelection && mode === 'unit') {
    return (
      <div className="space-y-4">
        <AlertBanner
          status="warning"
          title="Select a unit to continue."
          description="Choose which unit's payments, history, and statements you want to view."
        />
        <UnitSelectCard
          actorUnits={actorUnits}
          selectedUnitId={unitId}
          onSelect={handleUnitChange}
        />
      </div>
    );
  }

  if (isPending) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading payments" className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-20 rounded-md" />
          <Skeleton className="h-20 rounded-md" />
          <Skeleton className="h-20 rounded-md" />
        </div>
        <Skeleton className="h-64 rounded-md" />
      </div>
    );
  }

  // The statement API answers 403 NO_UNIT_ASSOCIATION when the owner has no
  // linked unit. That is a setup gap the manager fixes, not a failure — "We
  // couldn't load your payment data" and a Retry that can never succeed told
  // the owner something was broken.
  if (isError && mode === 'unit' && isNoUnitAssociationError(error)) {
    return (
      <EmptyState
        size="section"
        illustration={<PropScene size="section" prop="coins" />}
        title="Your account isn't linked to a unit yet"
        description="Payments are tracked per unit. Once your manager links your account to your unit, your balance and history will show here."
        action={
          <Button asChild variant="outline">
            <Link href={`/help/contact?communityId=${communityId}`}>Contact management</Link>
          </Button>
        }
      />
    );
  }

  if (isError) {
    return (
      <AlertBanner
        status="danger"
        title="We couldn't load your payment data."
        description="Please try again or contact support if the issue persists."
        action={
          <button
            type="button"
            onClick={() => void refetch()}
            className="shrink-0 rounded-md border border-status-danger-border bg-status-danger-bg px-3 py-2 text-xs font-medium text-status-danger hover:opacity-90 min-h-10"
          >
            Retry
          </button>
        }
      />
    );
  }

  if (!data) {
    return (
      <Section>
        <div className="p-8 text-center">
          <p className="text-sm font-medium text-content">
            {mode === 'community'
              ? 'No payment activity yet for this community.'
              : 'All caught up!'}
          </p>
          <p className="mt-1 text-sm text-content-tertiary">
            {mode === 'community'
              ? "Once assessments or rent are generated, you'll see them listed here."
              : 'You have no outstanding assessments.'}
          </p>
        </div>
      </Section>
    );
  }

  const lineItems: LineItem[] = data.lineItems;
  const unpaidItems = lineItems.filter(
    (li) => li.status === 'pending' || li.status === 'partially_paid' || li.status === 'overdue',
  );
  const paidItems = lineItems.filter((li) => li.status === 'paid');
  // Money comes from the server's exact totals, which cover every outstanding
  // item. Summing the listed rows undercounts whenever the list is capped; the
  // row sums remain only as a fallback for payloads without `summary`.
  const totalDueCents = data.summary?.totalDueCents
    ?? unpaidItems.reduce((sum, li) => sum + li.amountCents + li.lateFeeCents, 0);
  const overdueCount = data.summary?.overdueCount
    ?? unpaidItems.filter((li) => li.status === 'overdue').length;
  const outstandingCount = data.summary?.outstandingCount ?? unpaidItems.length;
  const processingCount = unpaidItems.filter((li) => li.paymentProcessing).length;
  const balanceLabel = mode === 'community' ? 'Community Balance' : 'Current Balance';
  /*
   * Resident-only, and only when something is owed that is not already being paid. In community mode
   * the viewer is staff reading someone else's ledger, not a person who needs
   * to know where to send a cheque; with nothing outstanding the table already
   * says "All caught up!" and payment guidance would be noise.
   */
  const showOfflinePaymentGuidance
    = mode === 'unit' && !paymentsEnabled && outstandingCount > processingCount;

  return (
    <div className="space-y-6">
      {hasMultipleUnits && mode === 'unit' && (
        <UnitSelectCard
          actorUnits={actorUnits}
          selectedUnitId={unitId}
          onSelect={handleUnitChange}
        />
      )}

      {data.truncated && (
        <AlertBanner
          status="warning"
          title="Some items aren't listed"
          description="Upcoming lists the oldest-due items first and Payment History the most recent. Total due, the overdue count and the balance include everything."
        />
      )}

      {/* Balance Summary */}
      <div className="grid gap-4 sm:grid-cols-3">
        <SummaryCard
          label={balanceLabel}
          value={formatCents(data.balanceCents)}
          accent={data.balanceCents > 0 ? 'red' : data.balanceCents === 0 ? 'green' : 'blue'}
        />
        <SummaryCard
          label="Total Due"
          value={formatCents(totalDueCents)}
          accent={totalDueCents > 0 ? 'yellow' : 'green'}
        />
        <SummaryCard
          label="Overdue Items"
          value={String(overdueCount)}
          accent={overdueCount > 0 ? 'red' : 'green'}
        />
      </div>

      {showOfflinePaymentGuidance && (
        <OfflinePaymentGuidance communityId={communityId} contact={managementContact} />
      )}

      <Section>
        {/* Tab Navigation + Actions */}
        <div className="flex flex-col gap-2 border-b border-edge px-4 sm:flex-row sm:items-end sm:justify-between">
          <nav className="flex gap-4">
            <TabButton
              ref={upcomingTabRef}
              label="Upcoming"
              count={outstandingCount}
              active={activeTab === 'upcoming'}
              onClick={() => setActiveTab('upcoming')}
            />
            <TabButton
              label="Payment History"
              count={paidItems.length}
              active={activeTab === 'history'}
              onClick={() => setActiveTab('history')}
            />
          </nav>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mb-2 self-start sm:self-auto"
            onClick={() => {
              const params = new URLSearchParams({ communityId: String(communityId) });
              if (unitId) params.set('unitId', String(unitId));
              window.open(`/api/v1/finance/export/statement?${params}`, '_blank');
            }}
          >
            <Download aria-hidden="true" className="size-4" />
            Download PDF
          </Button>
        </div>

        {/* Tab Content */}
        {activeTab === 'upcoming' && (
          <UpcomingAssessments
            items={unpaidItems}
            onPay={openPayment}
            canPay={canPay}
            feePolicy={feePolicy}
            showUnitColumn={showUnitColumn}
          />
        )}

        {activeTab === 'history' && (
          <PaymentHistory items={paidItems} showUnitColumn={showUnitColumn} />
        )}
      </Section>

      {/* One dialog around the form, its loading state and its failed download, so
          swapping between them does not close a dialog and open another. */}
      {payingLineItem && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !submittingRef.current) setPayingLineItem(null);
          }}
        >
          <DialogContent
            aria-describedby={undefined}
            onInteractOutside={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const opener = openerRef.current;
              (opener?.isConnected ? opener : upcomingTabRef.current)?.focus();
            }}
          >
            <DialogHeader>
              <DialogTitle>Make Payment</DialogTitle>
            </DialogHeader>
            <PaymentDialog
              communityId={communityId}
              lineItem={payingLineItem}
              unitId={unitId}
              onClose={() => setPayingLineItem(null)}
              onSuccess={() => {
                openerRef.current = null;
                setPayingLineItem(null);
                refetch();
              }}
              onSubmittingChange={(submitting) => {
                submittingRef.current = submitting;
              }}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function UnitSelectCard({
  actorUnits,
  selectedUnitId,
  onSelect,
}: {
  actorUnits: Array<{ id: number; label: string }>;
  selectedUnitId?: number;
  onSelect: (unitId: number) => void;
}) {
  if (actorUnits.length === 0) {
    return null;
  }

  return (
    <Section className="p-4">
      <label htmlFor="payments-unit-select" className="block text-sm font-medium text-content">
        Unit
      </label>
      <p className="mt-1 text-xs text-content-tertiary">
        Payments, statements, and exports are shown for the selected unit.
      </p>
      <select
        id="payments-unit-select"
        className="mt-3 w-full rounded-sm border border-edge-control bg-surface-card px-3 py-2 text-sm text-content focus:border-interactive focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-interactive"
        value={selectedUnitId ?? ''}
        onChange={(event) => onSelect(Number(event.target.value))}
      >
        <option value="" disabled>
          Select a unit
        </option>
        {actorUnits.map((unit) => (
          <option key={unit.id} value={unit.id}>
            {unit.label}
          </option>
        ))}
      </select>
    </Section>
  );
}

/* ─────── Sub-components ─────── */

function SummaryCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent: 'red' | 'green' | 'yellow' | 'blue';
}) {
  const colors: Record<string, string> = {
    red: 'border-status-danger-border bg-status-danger-bg',
    green: 'border-status-success-border bg-status-success-bg',
    yellow: 'border-status-warning-border bg-status-warning-bg',
    blue: 'border-status-info-border bg-interactive-subtle',
  };
  const textColors: Record<string, string> = {
    red: 'text-status-danger',
    green: 'text-status-success',
    yellow: 'text-status-warning',
    blue: 'text-interactive',
  };

  return (
    <div className={`rounded-md border p-4 ${colors[accent]}`}>
      <p className="text-xs font-medium text-content-tertiary">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${textColors[accent]}`}>{value}</p>
    </div>
  );
}

const TAB_BASE =
  'inline-flex min-h-11 items-center whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors duration-quick md:min-h-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus';
const TAB_ACTIVE = 'border-content font-semibold text-content';
const TAB_IDLE = 'border-transparent text-content-tertiary hover:text-content';

function TabButton({
  ref,
  label,
  count,
  active,
  onClick,
}: {
  ref?: Ref<HTMLButtonElement>;
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-current={active ? 'true' : undefined}
      className={`${TAB_BASE} ${active ? TAB_ACTIVE : TAB_IDLE}`}
    >
      {label}
      {count > 0 && (
        <span
          className={`ml-2 inline-flex items-center rounded-full px-2 py-1 text-xs font-medium ${
            active ? 'bg-interactive-subtle text-interactive' : 'bg-surface-muted text-content-secondary'
          }`}
        >
          {count}
        </span>
      )}
    </button>
  );
}

function unitLabel(item: LineItem): string {
  if ('unitLabel' in item && item.unitLabel) {
    return item.unitLabel;
  }
  if ('unitNumber' in item && item.unitNumber) {
    return `Unit ${item.unitNumber}`;
  }
  return `Unit #${item.unitId}`;
}

const TH = 'px-3 py-2 text-left text-sm font-medium text-content-secondary';
const TH_RIGHT = 'px-3 py-2 text-right text-sm font-medium text-content-secondary';
const TD = 'px-3 py-2 align-top text-sm text-content md:text-base';
const TD_RIGHT = 'px-3 py-2 align-top text-right text-sm text-content md:text-base';

function UpcomingAssessments({
  items,
  onPay,
  canPay,
  feePolicy,
  showUnitColumn,
}: {
  items: LineItem[];
  feePolicy?: PaymentFeePolicy;
  onPay: (item: UnitLineItem, event: MouseEvent<HTMLElement>) => void;
  canPay: boolean;
  showUnitColumn: boolean;
}) {
  if (items.length === 0) {
    return (
      <div className="p-8 text-center">
        <svg
          className="mx-auto h-10 w-10 text-status-success"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
        <p className="mt-2 text-sm font-medium text-content">All caught up!</p>
        <p className="text-sm text-content-tertiary">You have no outstanding assessments.</p>
      </div>
    );
  }

  // A clearing payment shows even after online payments are switched off, when
  // the resident would otherwise look for another way to pay the same charge.
  const showActionColumn = canPay || items.some((item) => item.paymentProcessing);

  return (
    <>
      <table className="w-full divide-y divide-edge">
        <thead className="bg-surface-page">
          <tr>
            {showUnitColumn && <th className={TH}>Unit</th>}
            <th className={TH}>Due date</th>
            <th className={`${TH} hidden md:table-cell`}>Status</th>
            <th className={`${TH_RIGHT} hidden md:table-cell`}>Amount</th>
            <th className={`${TH_RIGHT} hidden md:table-cell`}>Late fee</th>
            <th className={TH_RIGHT}>Total</th>
            {showActionColumn && <th className={TH_RIGHT}>Action</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-edge-subtle">
          {items.map((item) => {
            const totalCents = item.amountCents + item.lateFeeCents;
            return (
              <tr key={item.id} className="hover:bg-surface-hover">
                {showUnitColumn && <td className={TD}>{unitLabel(item)}</td>}
                <td className={TD}>
                  <span className="whitespace-nowrap">{formatDate(item.dueDate)}</span>
                  <span className="mt-1 block md:hidden">
                    <LineItemStatusGlyph status={item.status} />
                  </span>
                  <span className="mt-1 block text-xs text-content-tertiary md:hidden">
                    {formatCents(item.amountCents)}
                    {item.lateFeeCents > 0 && ` + ${formatCents(item.lateFeeCents)} late fee`}
                  </span>
                </td>
                <td className="hidden px-3 py-2 align-top md:table-cell">
                  <LineItemStatusGlyph status={item.status} />
                </td>
                <td className={`${TD_RIGHT} hidden whitespace-nowrap md:table-cell`}>{formatCents(item.amountCents)}</td>
                <td className={`${TD_RIGHT} hidden whitespace-nowrap text-content-tertiary md:table-cell`}>
                  {item.lateFeeCents > 0 ? formatCents(item.lateFeeCents) : '-'}
                </td>
                <td className={`${TD_RIGHT} whitespace-nowrap font-medium`}>{formatCents(totalCents)}</td>
                {showActionColumn && (
                  <td className="px-3 py-2 text-right align-top">
                    {item.paymentProcessing ? (
                      <StatusGlyph kind="in-progress" label="Payment processing" className="text-left" />
                    ) : canPay && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onPointerEnter={preloadPaymentDialog}
                        onFocus={preloadPaymentDialog}
                        onClick={(event) => onPay(item, event)}
                      >
                        Pay Now
                      </Button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {feePolicy === 'owner_pays' && canPay && (
        <SectionFooter note="Online payments include a small convenience fee." />
      )}
    </>
  );
}

function PaymentHistory({
  items,
  showUnitColumn,
}: {
  items: LineItem[];
  showUnitColumn: boolean;
}) {
  if (items.length === 0) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-content-tertiary">No payment history yet.</p>
      </div>
    );
  }

  return (
    <table className="w-full divide-y divide-edge">
      <thead className="bg-surface-page">
        <tr>
          {showUnitColumn && <th className={TH}>Unit</th>}
          <th className={TH}>Due date</th>
          <th className={`${TH} hidden md:table-cell`}>Paid on</th>
          <th className={TH_RIGHT}>Amount</th>
          <th className={`${TH} hidden md:table-cell`}>Status</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-edge-subtle">
        {items.map((item) => (
          <tr key={item.id} className="hover:bg-surface-hover">
            {showUnitColumn && <td className={TD}>{unitLabel(item)}</td>}
            <td className={TD}>
              <span className="whitespace-nowrap">{formatDate(item.dueDate)}</span>
              <span className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-content-tertiary md:hidden">
                <LineItemStatusGlyph status="paid" />
                {item.paidAt && <span>{formatShortDate(item.paidAt)}</span>}
              </span>
            </td>
            <td className={`${TD} hidden whitespace-nowrap text-content-secondary md:table-cell`}>
              {item.paidAt ? formatShortDate(item.paidAt) : '-'}
            </td>
            <td className={`${TD_RIGHT} whitespace-nowrap`}>{formatCents(item.amountCents)}</td>
            <td className="hidden px-3 py-2 align-top md:table-cell">
              <LineItemStatusGlyph status="paid" />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
