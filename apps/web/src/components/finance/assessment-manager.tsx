'use client';

import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import type { CommunityType } from '@propertypro/shared';
import { Section, SectionHeader } from '@propertypro/ui/components/shared/section';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import { AlertBanner } from '@/components/shared/alert-banner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useAssessmentLineItems,
  useAssessments,
  useCreateAssessment,
  useDeleteAssessment,
  useUpdateAssessment,
  type Assessment,
} from '@/hooks/use-finance';
import { formatDateOnly } from '@/lib/utils/format-date';

// Only an empty community renders it, so it loads on demand (perf-check budget).
const AssessmentsFirstRun = dynamic(
  () => import('./assessments-empty').then((m) => m.AssessmentsFirstRun),
  { loading: () => <div className="min-h-96 animate-pulse rounded-md bg-surface-muted" aria-hidden="true" /> },
);

// Only an uncharged One-Time assessment renders it.
const OneTimeCharges = dynamic(
  () => import('./one-time-charges').then((m) => m.OneTimeCharges),
  { loading: () => <div className="h-24 animate-pulse rounded-md bg-surface-muted" aria-hidden="true" /> },
);

/* ─────── Types ─────── */

interface AssessmentManagerProps {
  communityId: number;
  communityType: CommunityType;
  userId: string;
  userRole: string;
  /** The community's IANA time zone; one-time charges are dated by it. */
  timeZone: string;
}

/* ─────── Helpers ─────── */

function formatCents(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}

const FREQUENCY_LABELS: Record<string, string> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  annual: 'Annual',
  one_time: 'One-Time',
};

const STATUS_GLYPH: Record<string, StatusGlyphKind> = {
  pending: 'not-started',
  overdue: 'overdue',
  paid: 'done',
  waived: 'not-started',
};

const STATUS_STYLES: Record<string, string> = {
  pending: 'bg-status-warning-bg text-status-warning',
  overdue: 'bg-status-danger-bg text-status-danger',
  paid: 'bg-status-success-bg text-status-success',
  waived: 'bg-surface-muted text-content-secondary',
};

/* ─────── Main Component ─────── */

export function AssessmentManager({ communityId, communityType, userId, userRole, timeZone }: AssessmentManagerProps) {
  const [showCreate, setShowCreate] = useState(false);
  const [editingAssessment, setEditingAssessment] = useState<Assessment | null>(null);
  const [selectedAssessment, setSelectedAssessment] = useState<Assessment | null>(null);

  const { data: assessments, isLoading, isError } = useAssessments(communityId);

  // The dialogs have no Radix trigger, so without these focus falls to <body> on close.
  const openerRef = useRef<HTMLElement | null>(null);
  const createButtonRef = useRef<HTMLButtonElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const returnFocus = () => {
    const opener = openerRef.current;
    const target = opener?.isConnected ? opener : createButtonRef.current ?? rootRef.current;
    target?.focus();
  };

  // The list refetches after a dialog closes, and can take the opener (the first-run
  // button, a deleted assessment's Edit) and the focus on it away.
  useEffect(() => {
    if (!openerRef.current || openerRef.current.isConnected) return;
    if (document.activeElement === document.body) returnFocus();
    openerRef.current = null;
  }, [assessments]);

  const openCreate = (event: MouseEvent<HTMLElement>) => {
    openerRef.current = event.currentTarget;
    setShowCreate(true);
  };
  const openEdit = (assessment: Assessment, event: MouseEvent<HTMLElement>) => {
    openerRef.current = event.currentTarget;
    setEditingAssessment(assessment);
  };

  if (isLoading) {
    return (
      <Section>
        <SectionHeader title="Assessments" description="Create and manage community assessments and dues." />
        <div role="status" aria-busy="true" className="space-y-3 p-4">
          <span className="sr-only">Loading assessments</span>
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      </Section>
    );
  }

  if (isError) {
    return (
      <AlertBanner status="danger" title="Failed to load assessments." />
    );
  }

  const isEmpty = assessments?.length === 0;

  return (
    <div ref={rootRef} tabIndex={-1} className="space-y-5">
      {/* The header with its one primary is hidden while empty, when the first-run hero owns the action (spec D19). */}
      {isEmpty ? (
        <AssessmentsFirstRun
          communityId={communityId}
          communityType={communityType}
          onCreate={openCreate}
        />
      ) : (
        <Section bare>
          <SectionHeader
            title="Assessments"
            description="Create and manage community assessments and dues."
            action={<Button ref={createButtonRef} onClick={openCreate}>Create Assessment</Button>}
          />
          <div className="grid gap-3 pt-4">
            {assessments?.map((assessment) => (
              <AssessmentCard
                key={assessment.id}
                assessment={assessment}
                onClick={() => setSelectedAssessment(assessment)}
                onEdit={(event) => openEdit(assessment, event)}
                isSelected={selectedAssessment?.id === assessment.id}
              />
            ))}
          </div>
        </Section>
      )}

      {/* Line Items Detail */}
      {selectedAssessment && (
        <LineItemsPanel
          communityId={communityId}
          assessment={selectedAssessment}
          timeZone={timeZone}
          onClose={() => setSelectedAssessment(null)}
        />
      )}

      {showCreate && (
        <CreateAssessmentDialog
          communityId={communityId}
          onClose={() => setShowCreate(false)}
          onCreated={() => {
            setShowCreate(false);
          }}
          returnFocus={returnFocus}
        />
      )}

      {editingAssessment && (
        <EditAssessmentDialog
          communityId={communityId}
          assessment={editingAssessment}
          onClose={() => setEditingAssessment(null)}
          onUpdated={() => {
            setEditingAssessment(null);
            setSelectedAssessment(null);
          }}
          returnFocus={returnFocus}
        />
      )}
    </div>
  );
}

/* ─────── Assessment Card ─────── */

function AssessmentCard({
  assessment,
  onClick,
  onEdit,
  isSelected,
}: {
  assessment: Assessment;
  onClick: () => void;
  onEdit: (event: MouseEvent<HTMLElement>) => void;
  isSelected: boolean;
}) {
  return (
    // The title is the card's button, stretched over the whole card. Edit sits above it
    // as its sibling: a button inside a button is hidden from screen readers.
    <div
      className={`relative w-full rounded-md border bg-surface-card p-4 text-left transition-colors duration-quick hover:border-interactive ${
        isSelected ? 'border-interactive ring-1 ring-interactive' : 'border-edge'
      }`}
    >
      <div className="flex items-start justify-between">
        <div>
          <h3 className="text-sm font-semibold text-content">
            <button
              type="button"
              aria-pressed={isSelected}
              onClick={onClick}
              className="text-left after:absolute after:inset-0 after:content-['']"
            >
              {assessment.title}
            </button>
          </h3>
          {assessment.description && (
            <p className="mt-0.5 text-sm text-content-tertiary line-clamp-1">{assessment.description}</p>
          )}
        </div>
        <div className="text-right">
          <p className="text-sm font-semibold text-content">{formatCents(assessment.amountCents)}</p>
          <p className="text-xs text-content-tertiary">{FREQUENCY_LABELS[assessment.frequency] || assessment.frequency}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-content-tertiary">
        <span className={`inline-flex rounded-full px-2 py-0.5 font-medium ${assessment.isActive ? 'bg-status-success-bg text-status-success' : 'bg-surface-muted text-content-secondary'}`}>
          {assessment.isActive ? 'Active' : 'Inactive'}
        </span>
        {assessment.dueDay && <span>Due on day {assessment.dueDay}</span>}
        {assessment.lateFeeAmountCents > 0 && (
          <span>Late fee: {formatCents(assessment.lateFeeAmountCents)} after {assessment.lateFeeDaysGrace}d</span>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={onEdit}
          className="relative ml-auto"
        >
          Edit
        </Button>
      </div>
    </div>
  );
}

/* ─────── Line Items Panel ─────── */

function LineItemsPanel({
  communityId,
  assessment,
  timeZone,
  onClose,
}: {
  communityId: number;
  assessment: Assessment;
  timeZone: string;
  onClose: () => void;
}) {
  const { data: lineItems, isLoading } = useAssessmentLineItems(communityId, assessment.id);
  // Focus lands here after Generate charges, whose form unmounts when the charges load.
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  const statusCounts = lineItems?.reduce(
    (acc, li) => {
      acc[li.status] = (acc[li.status] || 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  ) ?? {};

  return (
    <Section>
      <div className="flex items-center justify-between gap-3 border-b border-edge-strong px-4 py-3">
        <div>
          <h3 ref={headingRef} tabIndex={-1} className="text-sm font-semibold text-content">
            {assessment.title} — Line Items
          </h3>
          {lineItems && (
            <div className="mt-1 flex flex-wrap gap-2">
              {Object.entries(statusCounts).map(([status, count]) => (
                <span
                  key={status}
                  className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[status] || 'bg-surface-muted text-content-secondary'}`}
                >
                  {count} {status}
                </span>
              ))}
            </div>
          )}
        </div>
        <button
          onClick={onClose}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-md p-1 text-content-disabled hover:bg-surface-muted hover:text-content-secondary md:size-8"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <div className="p-4">
        {isLoading ? (
          <div role="status" aria-busy="true" className="space-y-2">
            <span className="sr-only">Loading charges</span>
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : lineItems && lineItems.length === 0 ? (
          assessment.frequency === 'one_time' ? (
            <OneTimeCharges
              communityId={communityId}
              assessment={assessment}
              timeZone={timeZone}
              onCharged={() => headingRef.current?.focus()}
            />
          ) : (
            <p className="py-4 text-center text-sm text-content-tertiary">
              No charges yet. Every unit is charged on the 1st of each month this assessment falls due.
            </p>
          )
        ) : (
          <table className="w-full divide-y divide-edge">
            <thead>
              <tr>
                <th className="px-3 py-2 text-left text-sm font-medium text-content-secondary">Unit</th>
                <th className="px-3 py-2 text-left text-sm font-medium text-content-secondary">Due date</th>
                <th className="hidden px-3 py-2 text-left text-sm font-medium text-content-secondary md:table-cell">Status</th>
                <th className="px-3 py-2 text-right text-sm font-medium text-content-secondary">Amount</th>
                <th className="hidden px-3 py-2 text-right text-sm font-medium text-content-secondary md:table-cell">Late fee</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-edge-subtle">
              {lineItems?.map((li) => (
                <tr key={li.id} className="hover:bg-surface-hover">
                  <td className="whitespace-nowrap px-3 py-2 align-top text-sm text-content">
                    {li.unitLabel ?? `Unit #${li.unitId}`}
                  </td>
                  <td className="px-3 py-2 align-top text-sm text-content-secondary">
                    <span className="whitespace-nowrap">{formatDateOnly(li.dueDate)}</span>
                    <span className="mt-1 block md:hidden">
                      <LineItemStatus status={li.status} />
                    </span>
                  </td>
                  <td className="hidden px-3 py-2 align-top md:table-cell">
                    <LineItemStatus status={li.status} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right align-top text-sm text-content">
                    {formatCents(li.amountCents)}
                    {li.lateFeeCents > 0 && (
                      <span className="block text-xs text-content-tertiary md:hidden">
                        Late fee {formatCents(li.lateFeeCents)}
                      </span>
                    )}
                  </td>
                  <td className="hidden whitespace-nowrap px-3 py-2 text-right align-top text-sm text-content-tertiary md:table-cell">
                    {li.lateFeeCents > 0 ? formatCents(li.lateFeeCents) : '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Section>
  );
}

function LineItemStatus({ status }: { status: string }) {
  return (
    <StatusGlyph
      kind={STATUS_GLYPH[status] ?? 'not-started'}
      label={status.charAt(0).toUpperCase() + status.slice(1)}
    />
  );
}

/* ─────── Dialog frame ─────── */

function AssessmentDialogFrame({
  title,
  isSaving,
  onClose,
  returnFocus,
  children,
}: {
  title: string;
  isSaving: boolean;
  onClose: () => void;
  returnFocus: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        aria-describedby={undefined}
        onInteractOutside={(event) => event.preventDefault()}
        // A stray Escape would close the form before the save's error can show in it.
        onEscapeKeyDown={(event) => { if (isSaving) event.preventDefault(); }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/* ─────── Create Assessment Dialog ─────── */

function CreateAssessmentDialog({
  communityId,
  onClose,
  onCreated,
  returnFocus,
}: {
  communityId: number;
  onClose: () => void;
  onCreated: () => void;
  returnFocus: () => void;
}) {
  const fieldId = useId();
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    amountDollars: '',
    frequency: 'monthly',
    dueDay: '1',
    lateFeeDollars: '',
    lateFeeDaysGrace: '15',
  });
  const [error, setError] = useState<string | null>(null);

  const mutation = useCreateAssessment(communityId);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!formData.title.trim()) {
      setError('Title is required');
      return;
    }
    const amount = parseFloat(formData.amountDollars);
    if (isNaN(amount) || amount <= 0) {
      setError('Amount must be a positive number');
      return;
    }

    mutation.mutate({
      title: formData.title,
      description: formData.description || null,
      amountCents: Math.round(amount * 100),
      frequency: formData.frequency as Assessment['frequency'],
      dueDay: formData.dueDay ? parseInt(formData.dueDay, 10) : null,
      lateFeeAmountCents: formData.lateFeeDollars
        ? Math.round(parseFloat(formData.lateFeeDollars) * 100)
        : 0,
      lateFeeDaysGrace: parseInt(formData.lateFeeDaysGrace, 10) || 0,
    }, {
      onSuccess: () => onCreated(),
      onError: (err) => {
        setError(err instanceof Error ? err.message : 'Failed to create assessment');
      },
    });
  };

  const updateField = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  return (
    <AssessmentDialogFrame
      title="Create Assessment"
      isSaving={mutation.isPending}
      onClose={onClose}
      returnFocus={returnFocus}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={`${fieldId}-title`} className="block text-sm font-medium text-content-secondary">Title</label>
          <input
            id={`${fieldId}-title`}
            type="text"
            value={formData.title}
            onChange={(e) => updateField('title', e.target.value)}
            placeholder="Monthly Maintenance Assessment"
            className="mt-1 w-full rounded-md border border-edge-control px-3 py-2 text-sm focus:border-edge-focus focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
          />
        </div>

        <div>
          <label htmlFor={`${fieldId}-description`} className="block text-sm font-medium text-content-secondary">Description (optional)</label>
          <textarea
            id={`${fieldId}-description`}
            value={formData.description}
            onChange={(e) => updateField('description', e.target.value)}
            rows={2}
            className="mt-1 w-full rounded-md border border-edge-control px-3 py-2 text-sm focus:border-edge-focus focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor={`${fieldId}-amount`} className="block text-sm font-medium text-content-secondary">Amount ($)</label>
            <input
              id={`${fieldId}-amount`}
              type="number"
              step="0.01"
              min="0.01"
              value={formData.amountDollars}
              onChange={(e) => updateField('amountDollars', e.target.value)}
              placeholder="350.00"
              className="mt-1 w-full rounded-md border border-edge-control px-3 py-2 text-sm focus:border-edge-focus focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
            />
          </div>
          <div>
            <label htmlFor={`${fieldId}-frequency`} className="block text-sm font-medium text-content-secondary">Frequency</label>
            <select
              id={`${fieldId}-frequency`}
              value={formData.frequency}
              onChange={(e) => updateField('frequency', e.target.value)}
              className="mt-1 w-full rounded-md border border-edge-control px-3 py-2 text-sm focus:border-edge-focus focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
            >
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="annual">Annual</option>
              <option value="one_time">One-Time</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <div>
            <label htmlFor={`${fieldId}-due-day`} className="block text-sm font-medium text-content-secondary">Due Day</label>
            <input
              id={`${fieldId}-due-day`}
              type="number"
              min="1"
              max="31"
              value={formData.dueDay}
              onChange={(e) => updateField('dueDay', e.target.value)}
              className="mt-1 w-full rounded-md border border-edge-control px-3 py-2 text-sm focus:border-edge-focus focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
            />
          </div>
          <div>
            <label htmlFor={`${fieldId}-late-fee`} className="block text-sm font-medium text-content-secondary">Late Fee ($)</label>
            <input
              id={`${fieldId}-late-fee`}
              type="number"
              step="0.01"
              min="0"
              value={formData.lateFeeDollars}
              onChange={(e) => updateField('lateFeeDollars', e.target.value)}
              placeholder="25.00"
              className="mt-1 w-full rounded-md border border-edge-control px-3 py-2 text-sm focus:border-edge-focus focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
            />
          </div>
          <div>
            <label htmlFor={`${fieldId}-grace-days`} className="block text-sm font-medium text-content-secondary">Grace Days</label>
            <input
              id={`${fieldId}-grace-days`}
              type="number"
              min="0"
              value={formData.lateFeeDaysGrace}
              onChange={(e) => updateField('lateFeeDaysGrace', e.target.value)}
              className="mt-1 w-full rounded-md border border-edge-control px-3 py-2 text-sm focus:border-edge-focus focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
            />
          </div>
        </div>

        {error && <p role="alert" className="text-sm text-status-danger">{error}</p>}

        <div className="flex gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-md border border-edge-strong bg-surface-card px-4 py-2.5 text-sm font-medium text-content-secondary hover:bg-surface-hover"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={mutation.isPending}
            className="flex-1 rounded-md bg-interactive px-4 py-2.5 text-sm font-medium text-content-inverse hover:bg-interactive-hover disabled:opacity-50"
          >
            {mutation.isPending ? 'Creating...' : 'Create Assessment'}
          </button>
        </div>
      </form>
    </AssessmentDialogFrame>
  );
}

/* ─────── Edit Assessment Dialog ─────── */

function EditAssessmentDialog({
  communityId,
  assessment,
  onClose,
  onUpdated,
  returnFocus,
}: {
  communityId: number;
  assessment: Assessment;
  onClose: () => void;
  onUpdated: () => void;
  returnFocus: () => void;
}) {
  const fieldId = useId();
  const [formData, setFormData] = useState({
    title: assessment.title,
    description: assessment.description ?? '',
    amountDollars: (assessment.amountCents / 100).toFixed(2),
    frequency: assessment.frequency,
    dueDay: assessment.dueDay ? String(assessment.dueDay) : '1',
    lateFeeDollars: assessment.lateFeeAmountCents > 0 ? (assessment.lateFeeAmountCents / 100).toFixed(2) : '',
    lateFeeDaysGrace: String(assessment.lateFeeDaysGrace),
    isActive: assessment.isActive,
  });
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const updateMutation = useUpdateAssessment(communityId, assessment.id);

  const deleteMutation = useDeleteAssessment(communityId, assessment.id);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!formData.title.trim()) {
      setError('Title is required');
      return;
    }
    const amount = parseFloat(formData.amountDollars);
    if (isNaN(amount) || amount <= 0) {
      setError('Amount must be a positive number');
      return;
    }

    updateMutation.mutate({
      title: formData.title,
      description: formData.description || null,
      amountCents: Math.round(parseFloat(formData.amountDollars) * 100),
      frequency: formData.frequency as Assessment['frequency'],
      dueDay: formData.dueDay ? parseInt(formData.dueDay, 10) : null,
      lateFeeAmountCents: formData.lateFeeDollars
        ? Math.round(parseFloat(formData.lateFeeDollars) * 100)
        : 0,
      lateFeeDaysGrace: parseInt(formData.lateFeeDaysGrace, 10) || 0,
      isActive: formData.isActive,
    }, {
      onSuccess: () => onUpdated(),
      onError: (err) => {
        setError(err instanceof Error ? err.message : 'Failed to update');
      },
    });
  };

  const updateField = (field: string, value: string | boolean) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  return (
    <AssessmentDialogFrame
      title="Edit Assessment"
      isSaving={updateMutation.isPending || deleteMutation.isPending}
      onClose={onClose}
      returnFocus={returnFocus}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={`${fieldId}-title`} className="block text-sm font-medium text-content-secondary">Title</label>
          <input
            id={`${fieldId}-title`}
            type="text"
            value={formData.title}
            onChange={(e) => updateField('title', e.target.value)}
            className="mt-1 w-full rounded-md border border-edge-control px-3 py-2 text-sm focus:border-edge-focus focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
          />
        </div>

        <div>
          <label htmlFor={`${fieldId}-description`} className="block text-sm font-medium text-content-secondary">Description (optional)</label>
          <textarea
            id={`${fieldId}-description`}
            value={formData.description}
            onChange={(e) => updateField('description', e.target.value)}
            rows={2}
            className="mt-1 w-full rounded-md border border-edge-control px-3 py-2 text-sm focus:border-edge-focus focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor={`${fieldId}-amount`} className="block text-sm font-medium text-content-secondary">Amount ($)</label>
            <input
              id={`${fieldId}-amount`}
              type="number"
              step="0.01"
              min="0.01"
              value={formData.amountDollars}
              onChange={(e) => updateField('amountDollars', e.target.value)}
              className="mt-1 w-full rounded-md border border-edge-control px-3 py-2 text-sm focus:border-edge-focus focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
            />
          </div>
          <div>
            <label htmlFor={`${fieldId}-frequency`} className="block text-sm font-medium text-content-secondary">Frequency</label>
            <select
              id={`${fieldId}-frequency`}
              value={formData.frequency}
              onChange={(e) => updateField('frequency', e.target.value)}
              className="mt-1 w-full rounded-md border border-edge-control px-3 py-2 text-sm focus:border-edge-focus focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
            >
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="annual">Annual</option>
              <option value="one_time">One-Time</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <div>
            <label htmlFor={`${fieldId}-due-day`} className="block text-sm font-medium text-content-secondary">Due Day</label>
            <input
              id={`${fieldId}-due-day`}
              type="number"
              min="1"
              max="31"
              value={formData.dueDay}
              onChange={(e) => updateField('dueDay', e.target.value)}
              className="mt-1 w-full rounded-md border border-edge-control px-3 py-2 text-sm focus:border-edge-focus focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
            />
          </div>
          <div>
            <label htmlFor={`${fieldId}-late-fee`} className="block text-sm font-medium text-content-secondary">Late Fee ($)</label>
            <input
              id={`${fieldId}-late-fee`}
              type="number"
              step="0.01"
              min="0"
              value={formData.lateFeeDollars}
              onChange={(e) => updateField('lateFeeDollars', e.target.value)}
              className="mt-1 w-full rounded-md border border-edge-control px-3 py-2 text-sm focus:border-edge-focus focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
            />
          </div>
          <div>
            <label htmlFor={`${fieldId}-grace-days`} className="block text-sm font-medium text-content-secondary">Grace Days</label>
            <input
              id={`${fieldId}-grace-days`}
              type="number"
              min="0"
              value={formData.lateFeeDaysGrace}
              onChange={(e) => updateField('lateFeeDaysGrace', e.target.value)}
              className="mt-1 w-full rounded-md border border-edge-control px-3 py-2 text-sm focus:border-edge-focus focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
            />
          </div>
        </div>

        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={formData.isActive}
            onChange={(e) => updateField('isActive', e.target.checked)}
            className="h-4 w-4 rounded border-edge-strong text-interactive focus-visible:ring-focus"
          />
          <span className="text-sm text-content-secondary">Active</span>
        </label>

        {error && <p role="alert" className="text-sm text-status-danger">{error}</p>}

        {confirmDelete && (
          <p role="alert" className="text-sm text-status-danger">
            Delete this assessment? Its unpaid charges will be cancelled and taken off each
            unit&apos;s balance. Charges already paid stay paid and are not refunded.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-2">
          {confirmDelete ? (
            <>
              <button
                type="button"
                onClick={() => {
                  deleteMutation.mutate(undefined, {
                    onSuccess: () => onUpdated(),
                    onError: (err) => {
                      setError(err instanceof Error ? err.message : 'Failed to delete');
                    },
                  });
                }}
                disabled={deleteMutation.isPending}
                className="rounded-md bg-status-danger px-3 py-1.5 text-xs font-medium text-content-inverse hover:opacity-90 disabled:opacity-50"
              >
                {deleteMutation.isPending ? 'Deleting...' : 'Confirm Delete'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="text-xs text-content-tertiary hover:text-content-secondary"
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="rounded-md border border-status-danger-border px-3 py-1.5 text-xs font-medium text-status-danger hover:bg-status-danger-bg"
            >
              Delete
            </button>
          )}
          <div className="ml-auto flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-edge-strong bg-surface-card px-4 py-2.5 text-sm font-medium text-content-secondary hover:bg-surface-hover"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={updateMutation.isPending}
              className="rounded-md bg-interactive px-4 py-2.5 text-sm font-medium text-content-inverse hover:bg-interactive-hover disabled:opacity-50"
            >
              {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </div>
      </form>
    </AssessmentDialogFrame>
  );
}
