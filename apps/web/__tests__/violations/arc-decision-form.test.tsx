/**
 * `ArcDecisionForm` — the reviewer half of the ARC loop (#933).
 *
 * The behaviour worth pinning is the HB 1203 denial reason. The route contract
 * and the service both reject a denial with no written reason, so the server is
 * safe either way; what this component adds is telling the reviewer *before*
 * they click, instead of surfacing a 400 about a field the form never asked
 * about.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { decideMock, reviewMock, toastSuccessMock } = vi.hoisted(() => ({
  decideMock: vi.fn(),
  reviewMock: vi.fn(),
  toastSuccessMock: vi.fn(),
}));

vi.mock('@/hooks/use-arc', () => ({
  useDecideArcSubmission: () => ({ mutateAsync: decideMock, isPending: false }),
  useReviewArcSubmission: () => ({ mutateAsync: reviewMock, isPending: false }),
}));

vi.mock('sonner', () => ({
  toast: { success: toastSuccessMock, error: vi.fn(), warning: vi.fn() },
}));

import { ArcDecisionForm } from '@/components/violations/ArcDecisionForm';
import type { ArcSubmission, ArcSubmissionStatus } from '@/hooks/use-arc';

function makeSubmission(overrides: Partial<ArcSubmission> = {}): ArcSubmission {
  return {
    id: 7,
    communityId: 42,
    unitId: 101,
    submittedByUserId: 'resident-1',
    title: 'Replace front door',
    description: 'Mahogany, same footprint.',
    projectType: 'Windows or doors',
    estimatedStartDate: null,
    estimatedCompletionDate: null,
    attachmentDocumentIds: [],
    status: 'submitted',
    reviewNotes: null,
    ruleReference: null,
    decidedByUserId: null,
    decidedAt: null,
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
    ...overrides,
  };
}

function renderForm(status: ArcSubmissionStatus = 'submitted', reviewNotes: string | null = null) {
  const onComplete = vi.fn();
  render(
    <ArcDecisionForm
      submission={makeSubmission({ status, reviewNotes })}
      communityId={42}
      onComplete={onComplete}
    />,
  );
  return { onComplete };
}

describe('ArcDecisionForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    decideMock.mockResolvedValue({});
    reviewMock.mockResolvedValue({});
  });

  it('is headed one level under the review panel title', () => {
    renderForm();
    expect(screen.getByRole('heading', { level: 3, name: 'Record a decision' })).toBeVisible();
  });

  it('refuses a denial with no written reason, and never calls the API', async () => {
    // The HB 1203 requirement, enforced where the reviewer can see it.
    renderForm();

    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/HB 1203/);
    expect(decideMock).not.toHaveBeenCalled();
  });

  it('sends the written reason and the cited rule with a denial', async () => {
    // Before the rule field existed this case asserted a body WITHOUT
    // `ruleReference` — exactly the body the decide contract 400s.
    renderForm();

    fireEvent.change(screen.getByLabelText('Review notes'), {
      target: { value: 'Violates covenant 4.2 — no unfinished hardwood on street elevations.' },
    });
    fireEvent.change(screen.getByLabelText('Rule or covenant cited'), {
      target: { value: '  Declaration Art. VII §3  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));

    await waitFor(() =>
      expect(decideMock).toHaveBeenCalledWith({
        id: 7,
        decision: 'denied',
        reviewNotes: 'Violates covenant 4.2 — no unfinished hardwood on street elevations.',
        ruleReference: 'Declaration Art. VII §3',
      }),
    );
  });

  it('refuses a denial that has a reason but cites no rule, and never calls the API', async () => {
    // HB 1203 / §720.3035 asks for the rule, not just prose. The contract
    // rejects this body with a 400 on `ruleReference`; the form says so first,
    // in the contract's own words.
    renderForm();

    fireEvent.change(screen.getByLabelText('Review notes'), {
      target: { value: 'Street elevation must not show unfinished hardwood.' },
    });
    fireEvent.change(screen.getByLabelText('Rule or covenant cited'), {
      target: { value: '   ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Cite the specific rule or covenant relied on to deny this application \(Fla\. Stat\. §720\.3035\)/,
    );
    expect(decideMock).not.toHaveBeenCalled();
  });

  it('never sends a rule reference with an approval, even if one was typed', async () => {
    renderForm();

    fireEvent.change(screen.getByLabelText('Rule or covenant cited'), {
      target: { value: 'Declaration Art. VII §3' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    await waitFor(() => expect(decideMock).toHaveBeenCalledTimes(1));
    expect(decideMock.mock.calls[0]![0]).not.toHaveProperty('ruleReference');
  });

  it('describes Deny with what a denial still needs, and stops once both are filled', () => {
    renderForm();
    const deny = screen.getByRole('button', { name: 'Deny' });

    // Both empty: both help texts, so a screen-reader user hears why Deny will refuse.
    expect(deny).toHaveAccessibleDescription(/Required to deny.*HB 1203/);
    expect(deny).toHaveAccessibleDescription(/Declaration Art\. VII\s+§3/);

    fireEvent.change(screen.getByLabelText('Review notes'), {
      target: { value: 'Unfinished hardwood on a street elevation.' },
    });
    // Reason filled: only the rule's help text remains.
    expect(deny).not.toHaveAccessibleDescription(/HB 1203/);
    expect(deny).toHaveAccessibleDescription(/Declaration Art\. VII\s+§3/);

    fireEvent.change(screen.getByLabelText('Rule or covenant cited'), {
      target: { value: 'Declaration Art. VII §3' },
    });
    expect(deny).not.toHaveAttribute('aria-describedby');
  });

  it('reports both missing denial fields in one go, not one per click', async () => {
    renderForm();

    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/written reasons/);
    expect(alert).toHaveTextContent(/Fla\. Stat\. §720\.3035/);
    expect(decideMock).not.toHaveBeenCalled();
  });

  it("describes the rule field with the contract's citation examples", () => {
    renderForm();

    const field = screen.getByLabelText('Rule or covenant cited');
    expect(field).toHaveAccessibleDescription(/Declaration Art\. VII\s+§3/);
    expect(field).toHaveAccessibleDescription(/Architectural Guidelines §2\.4/);
  });

  it('does not require a reason to approve', async () => {
    // Asymmetric on purpose: the statute constrains denials, not approvals.
    renderForm();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    await waitFor(() =>
      expect(decideMock).toHaveBeenCalledWith({
        id: 7,
        decision: 'approved',
        reviewNotes: null,
      }),
    );
  });

  it('offers "Mark under review" only before review has started', () => {
    renderForm('submitted');
    expect(screen.getByRole('button', { name: 'Mark under review' })).toBeVisible();
  });

  it('drops "Mark under review" once already under review, but keeps the decision buttons', () => {
    renderForm('under_review');

    expect(screen.queryByRole('button', { name: 'Mark under review' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Deny' })).toBeVisible();
  });

  it.each(['approved', 'denied', 'withdrawn'] as const)(
    'renders nothing at all once %s — the service would reject every action',
    (status) => {
      const { container } = render(
        <ArcDecisionForm
          submission={makeSubmission({ status })}
          communityId={42}
          onComplete={vi.fn()}
        />,
      );
      expect(container).toBeEmptyDOMElement();
    },
  );

  it('pre-fills notes left by an earlier review step', () => {
    // `decideArcSubmissionForCommunity` falls back to the stored notes when the
    // decide call sends none, so the reviewer must see what is already there —
    // otherwise they would think a denial had no reason on file when it did.
    renderForm('under_review', 'Waiting on a color sample.');

    expect(screen.getByLabelText('Review notes')).toHaveValue('Waiting on a color sample.');
  });

  it('surfaces a server error instead of closing the panel', async () => {
    decideMock.mockRejectedValueOnce(new Error('ARC submission is already decided'));
    const { onComplete } = renderForm();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('already decided');
    expect(onComplete).not.toHaveBeenCalled();
  });
});
