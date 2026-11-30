'use client';

/**
 * Reviewer actions on an ARC submission: start review, approve, deny.
 *
 * A separate component rather than more code inside `ArcSubmissionsTab`, which
 * is already 257 lines doing list, filters and detail. Adding two forms would
 * give it a fourth job. The sibling precedent is `ViolationStatusTransition`,
 * which is likewise its own file beside the violations table.
 *
 * **The denial reason is required in the UI, not discovered as a 400.** HB 1203
 * requires an ARC denial to state the specific reason and identify the rule or
 * covenant relied on. Both the route contract and the service enforce that, so
 * a denial without notes fails either way — but failing at the server means a
 * reviewer writes a decision, clicks Deny, and gets a validation error for a
 * field the form never asked about. The requirement is surfaced here instead,
 * with the statute named, so the reviewer knows why before they type.
 *
 * The contract asks for TWO things on a denial, as separate fields: the written
 * reason (`reviewNotes`) and the rule or covenant cited (`ruleReference`). Prose
 * can satisfy a reader without naming the rule; the statute asks for the rule.
 * Until this form collected `ruleReference`, every denial it sent was a 400.
 */
import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  useDecideArcSubmission,
  useReviewArcSubmission,
  type ArcSubmission,
} from '@/hooks/use-arc';
import { allowedArcActions } from '@/lib/violations/arc-actions';

interface ArcDecisionFormProps {
  submission: ArcSubmission;
  communityId: number;
  /** Called after a successful mutation so the parent can close its panel. */
  onComplete: () => void;
}

export function ArcDecisionForm({
  submission,
  communityId,
  onComplete,
}: ArcDecisionFormProps) {
  const [reviewNotes, setReviewNotes] = useState(submission.reviewNotes ?? '');
  const [ruleReference, setRuleReference] = useState(submission.ruleReference ?? '');
  const [error, setError] = useState('');

  const reviewMutation = useReviewArcSubmission(communityId);
  const decideMutation = useDecideArcSubmission(communityId);
  const isSubmitting = reviewMutation.isPending || decideMutation.isPending;

  const actions = allowedArcActions(submission.status);
  const canReview = actions.includes('review');
  const canDecide = actions.includes('decide');

  const run = useCallback(
    async (label: string, work: () => Promise<unknown>) => {
      setError('');
      try {
        await work();
        toast.success(label);
        onComplete();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Action failed. Please try again.');
      }
    },
    [onComplete],
  );

  const handleDeny = useCallback(() => {
    // Checked before the request, so the reviewer is told what is missing
    // rather than shown a 400 about a field they were never prompted for.
    // Both problems are reported at once, not one per click.
    const problems: string[] = [];
    if (!reviewNotes.trim()) {
      problems.push(
        'A denial must include written reasons citing the specific rule or covenant relied on (HB 1203).',
      );
    }
    // Mirrors the contract's `ruleReference` refinement, message included.
    if (!ruleReference.trim()) {
      problems.push(
        'Cite the specific rule or covenant relied on to deny this application (Fla. Stat. §720.3035) — for example "Declaration Art. VII §3" or "Architectural Guidelines §2.4".',
      );
    }
    if (problems.length > 0) {
      setError(problems.join(' '));
      return;
    }
    return run('Application denied. The resident has been notified.', () =>
      decideMutation.mutateAsync({
        id: submission.id,
        decision: 'denied',
        reviewNotes: reviewNotes.trim(),
        ruleReference: ruleReference.trim(),
      }),
    );
  }, [decideMutation, reviewNotes, ruleReference, run, submission.id]);

  if (!canReview && !canDecide) {
    return null;
  }

  // Point Deny at the HELP TEXT of each empty required field, not at the field
  // itself: a form control contributes its (empty) value to a description, so
  // referencing the control would describe the button as nothing at all.
  const denialFieldsMissing = [
    !reviewNotes.trim() ? 'arc-review-notes-help' : null,
    !ruleReference.trim() ? 'arc-rule-reference-help' : null,
  ].filter(Boolean);

  return (
    <div className="space-y-4 rounded-md border border-edge bg-surface-hover p-4">
      <h3 className="text-sm font-semibold text-content">Record a decision</h3>

      {error && (
        <div role="alert" className="rounded-md bg-status-danger-bg px-3 py-2 text-sm text-status-danger">
          {error}
        </div>
      )}

      <div>
        <label htmlFor="arc-review-notes" className="mb-1 block text-sm font-medium text-content-secondary">
          Review notes
        </label>
        <textarea
          id="arc-review-notes"
          rows={5}
          value={reviewNotes}
          onChange={(e) => setReviewNotes(e.target.value)}
          aria-describedby="arc-review-notes-help"
          className="w-full rounded-md border border-edge-strong px-3 py-2 text-sm focus:border-edge-focus focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
          placeholder="Cite the rule or covenant this decision relies on."
        />
        <p id="arc-review-notes-help" className="mt-1 text-xs text-content-secondary">
          Optional to approve. <strong>Required to deny</strong> — Florida HB 1203
          requires a denial to state the specific reason and identify the rule or
          covenant relied on. This text is sent to the resident.
        </p>
      </div>

      {canDecide && (
        <div>
          <label htmlFor="arc-rule-reference" className="mb-1 block text-sm font-medium text-content-secondary">
            Rule or covenant cited
          </label>
          <Input
            id="arc-rule-reference"
            type="text"
            maxLength={500}
            value={ruleReference}
            onChange={(e) => setRuleReference(e.target.value)}
            aria-describedby="arc-rule-reference-help"
            placeholder="Declaration Art. VII §3"
          />
          <p id="arc-rule-reference-help" className="mt-1 text-xs text-content-secondary">
            <strong>Required to deny</strong> — for example &ldquo;Declaration Art. VII
            §3&rdquo; or &ldquo;Architectural Guidelines §2.4&rdquo;. Not sent with an approval.
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {canDecide && (
          <>
            <Button
              type="button"
              onClick={() =>
                run('Application approved. The resident has been notified.', () =>
                  decideMutation.mutateAsync({
                    id: submission.id,
                    decision: 'approved',
                    reviewNotes: reviewNotes.trim() || null,
                  }),
                )
              }
              disabled={isSubmitting}
            >
              Approve
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleDeny}
              disabled={isSubmitting}
              // Not `disabled` on a missing reason: a disabled button with no
              // explanation is a dead end. It stays clickable and explains.
              aria-describedby={
                denialFieldsMissing.length > 0 ? denialFieldsMissing.join(' ') : undefined
              }
            >
              Deny
            </Button>
          </>
        )}
        {canReview && submission.status === 'submitted' && (
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              run('Marked under review.', () =>
                reviewMutation.mutateAsync({
                  id: submission.id,
                  reviewNotes: reviewNotes.trim() || null,
                }),
              )
            }
            disabled={isSubmitting}
          >
            Mark under review
          </Button>
        )}
      </div>
    </div>
  );
}
