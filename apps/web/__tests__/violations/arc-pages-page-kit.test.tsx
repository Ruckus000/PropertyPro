/**
 * The ARC pages on the page kit: the reviewer queue as rows with a status
 * filter, the resident's first run, and the new-request form with Cancel in
 * the header and Submit in the form's footer.
 */
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { useArcSubmissionsMock, createMock, pushMock, withdrawMock } = vi.hoisted(() => ({
  withdrawMock: vi.fn(),
  useArcSubmissionsMock: vi.fn(),
  createMock: vi.fn(),
  pushMock: vi.fn(),
}));

vi.mock('@/hooks/use-arc', () => ({
  useArcSubmissions: useArcSubmissionsMock,
  useWithdrawArcSubmission: () => ({ mutateAsync: withdrawMock, isPending: false }),
  useReviewArcSubmission: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDecideArcSubmission: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateArcSubmission: () => ({ mutateAsync: createMock, isPending: false }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn() }),
  usePathname: () => '/arc-requests',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

import { ArcSubmissionsTab } from '@/components/violations/ArcSubmissionsTab';
import { ResidentArcRequests } from '@/components/violations/ResidentArcRequests';
import { ArcNewRequestPage } from '@/components/violations/ArcNewRequestPage';
import type { ArcSubmission } from '@/hooks/use-arc';

function makeSubmission(overrides: Partial<ArcSubmission> = {}): ArcSubmission {
  return {
    id: 7,
    communityId: 42,
    unitId: 101,
    unitLabel: 'Unit 1B',
    submittedByUserId: 'resident-1',
    title: 'Replace front door',
    description: 'Mahogany, same footprint.\nSecond line.',
    projectType: 'Windows or doors',
    estimatedStartDate: null,
    estimatedCompletionDate: null,
    attachmentDocumentIds: [],
    status: 'submitted',
    reviewNotes: null,
    ruleReference: null,
    decidedByUserId: null,
    decidedAt: null,
    createdAt: '2026-04-01T12:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
    ...overrides,
  };
}

function mockList(data: ArcSubmission[] | undefined, extra: Record<string, unknown> = {}) {
  useArcSubmissionsMock.mockReturnValue({
    data,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    ...extra,
  });
}

describe('reviewer queue', () => {
  beforeEach(() => vi.clearAllMocks());

  it('paints the page title and one row per request with its status word and meta', () => {
    mockList([
      makeSubmission(),
      makeSubmission({ id: 8, title: 'Install solar panels', status: 'under_review', unitLabel: 'Unit 2A' }),
    ]);
    render(<ArcSubmissionsTab communityId={42} />);

    expect(screen.getByRole('heading', { level: 1, name: 'ARC Requests' })).toBeVisible();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    // Status word, project type, unit and date share the meta line; the preview is the first line only.
    expect(
      screen.getByText('Submitted · Windows or doors · Unit 1B · Apr 1, 2026'),
    ).toBeVisible();
    expect(screen.getAllByText('Mahogany, same footprint.')).toHaveLength(2);
    expect(screen.queryByText(/Second line/)).toBeNull();
  });

  it('asks the API for the picked status and keeps all five filters', () => {
    mockList([makeSubmission()]);
    render(<ArcSubmissionsTab communityId={42} />);

    for (const name of ['All', 'Submitted', 'Under Review', 'Approved', 'Denied']) {
      expect(screen.getByRole('button', { name: new RegExp(`^${name}`) })).toBeVisible();
    }
    expect(useArcSubmissionsMock).toHaveBeenLastCalledWith(42, undefined);

    fireEvent.click(screen.getByRole('button', { name: /^Under Review/ }));
    expect(useArcSubmissionsMock).toHaveBeenLastCalledWith(42, { status: 'under_review' });
  });

  it('keeps the filters and says so when a filter matches nothing', () => {
    useArcSubmissionsMock.mockImplementation((_id: number, filter?: { status: string }) => ({
      data: filter ? [] : [makeSubmission()],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    }));
    render(<ArcSubmissionsTab communityId={42} />);

    fireEvent.click(screen.getByRole('button', { name: /^Denied/ }));
    expect(screen.getByText('No ARC submissions match this filter.')).toBeVisible();
    expect(screen.getByRole('button', { name: /^Denied/ })).toHaveAttribute('aria-pressed', 'true');
    // The counts describe the queue, so a request is still waiting under "Submitted".
    expect(screen.getByRole('button', { name: /^Submitted/ })).toHaveTextContent('Submitted1');

    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(screen.getByRole('button', { name: /^All/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows no counts, rather than zeros, while the whole queue is unknown', () => {
    let queueKnown = true;
    useArcSubmissionsMock.mockImplementation((_id: number, filter?: { status: string }) => ({
      data: filter || queueKnown ? [makeSubmission()] : undefined,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    }));
    render(<ArcSubmissionsTab communityId={42} />);
    queueKnown = false;
    fireEvent.click(screen.getByRole('button', { name: /^Under Review/ }));

    expect(screen.getByRole('button', { name: /^Submitted/ })).toHaveTextContent(/^Submitted$/);
  });

  it('shows a first-run block, without filters, when the queue is empty', () => {
    mockList([]);
    render(<ArcSubmissionsTab communityId={42} />);

    expect(screen.getByRole('heading', { level: 2, name: 'No ARC submissions found.' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Denied/ })).toBeNull();
  });

  it('opens the review panel from the title', () => {
    mockList([makeSubmission()]);
    render(<ArcSubmissionsTab communityId={42} />);

    fireEvent.click(screen.getByRole('button', { name: 'Replace front door' }));
    // The real decision form, found by its label.
    expect(screen.getByLabelText('Review notes')).toBeVisible();
  });

  it('returns focus to the title button when the panel closes', async () => {
    mockList([makeSubmission()]);
    render(<ArcSubmissionsTab communityId={42} />);

    const opener = screen.getByRole('button', { name: 'Replace front door' });
    fireEvent.click(opener);
    fireEvent.keyDown(screen.getByLabelText('Review notes'), { key: 'Escape' });

    await vi.waitFor(() => expect(screen.queryByLabelText('Review notes')).toBeNull());
    await vi.waitFor(() => expect(opener).toHaveFocus());
  });

  it('falls back to the active filter tab when the row has left the list', async () => {
    mockList([makeSubmission()]);
    const { rerender } = render(<ArcSubmissionsTab communityId={42} />);

    fireEvent.click(screen.getByRole('button', { name: 'Replace front door' }));
    // A decision moved the request out of this list.
    mockList([makeSubmission({ id: 9, title: 'Another request' })]);
    rerender(<ArcSubmissionsTab communityId={42} />);
    fireEvent.keyDown(screen.getByLabelText('Review notes'), { key: 'Escape' });

    await vi.waitFor(() => expect(screen.queryByLabelText('Review notes')).toBeNull());
    await vi.waitFor(() =>
      expect(screen.getByRole('button', { name: /^All/ })).toHaveFocus(),
    );
  });

  it('does not paint an About sentence claiming managers can add requests', () => {
    mockList([makeSubmission()]);
    render(<ArcSubmissionsTab communityId={42} />);
    expect(screen.queryByText(/Managers can add/)).toBeNull();
  });

  it('shows skeletons under the real header while loading', () => {
    mockList(undefined, { isLoading: true });
    render(<ArcSubmissionsTab communityId={42} />);

    expect(screen.getByRole('heading', { level: 1, name: 'ARC Requests' })).toBeVisible();
    expect(screen.getByRole('status', { name: 'Loading ARC requests' })).toBeVisible();
  });
});

describe('resident list', () => {
  beforeEach(() => vi.clearAllMocks());

  it('leaves the one action to the first-run block when there is nothing yet', () => {
    mockList([]);
    render(<ResidentArcRequests communityId={42} userId="resident-1" />);

    expect(screen.getAllByRole('link', { name: /request/i })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Start a request' })).toHaveAttribute(
      'href',
      '/arc-requests/new?communityId=42',
    );
    expect(screen.queryByRole('link', { name: 'New request' })).toBeNull();
  });

  it('offers New request in the header once there are requests', () => {
    mockList([makeSubmission()]);
    render(<ResidentArcRequests communityId={42} userId="resident-1" />);

    expect(screen.getByRole('link', { name: 'New request' })).toHaveAttribute(
      'href',
      '/arc-requests/new?communityId=42',
    );
  });

  it('does not invite a second submission when the load failed', () => {
    mockList(undefined, { isError: true });
    render(<ResidentArcRequests communityId={42} userId="resident-1" />);

    expect(screen.getByRole('alert')).toHaveTextContent(/couldn't load your requests/i);
    expect(screen.queryByRole('link', { name: 'New request' })).toBeNull();
  });

  it('offers Withdraw only on the viewer\'s own open requests, after confirm', () => {
    const confirmMock = vi.fn().mockReturnValue(true);
    vi.stubGlobal('confirm', confirmMock);
    withdrawMock.mockResolvedValue({});
    mockList([
      makeSubmission({ id: 1, title: 'Mine open', status: 'under_review' }),
      makeSubmission({ id: 2, title: 'Mine approved', status: 'approved' }),
      makeSubmission({ id: 3, title: 'Spouse open', submittedByUserId: 'resident-2' }),
    ]);
    render(<ResidentArcRequests communityId={42} userId="resident-1" />);

    const buttons = screen.getAllByRole('button', { name: 'Withdraw' });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0] as HTMLElement);
    expect(confirmMock).toHaveBeenCalledWith('Withdraw "Mine open"? This cannot be undone.');
    expect(withdrawMock).toHaveBeenCalledWith({ id: 1 });
  });

  it('puts the rule reference above the committee notes', () => {
    mockList([
      makeSubmission({
        status: 'denied',
        ruleReference: 'Declaration Art. VII §3',
        reviewNotes: 'Exceeds the height limit.',
      }),
    ]);
    render(<ResidentArcRequests communityId={42} userId="resident-1" />);

    const rule = screen.getByText('Rule or covenant relied on');
    const notes = screen.getByText('Committee notes');
    expect(rule.compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('new request page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createMock.mockResolvedValue({});
  });

  const units = [{ id: 101, label: 'Unit 1B' }];

  it('has Cancel only in the header and Submit request in the form footer', () => {
    render(<ArcNewRequestPage communityId={42} units={units} defaultUnitId={101} />);

    const header = document.querySelector('[data-page-header]') as HTMLElement;
    expect(within(header).getByRole('link', { name: 'Cancel' })).toHaveAttribute(
      'href',
      '/arc-requests?communityId=42',
    );
    expect(within(header).queryByRole('button', { name: 'Submit request' })).toBeNull();

    const form = document.querySelector('form') as HTMLFormElement;
    expect(within(form).getByRole('button', { name: 'Submit request' })).toHaveAttribute(
      'type',
      'submit',
    );
  });

  it('submits and returns to the list', async () => {
    render(<ArcNewRequestPage communityId={42} units={units} defaultUnitId={101} />);

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Replace front door' } });
    fireEvent.change(screen.getByLabelText('Type of project'), {
      target: { value: 'Windows or doors' },
    });
    fireEvent.change(screen.getByLabelText('What are you planning?'), {
      target: { value: 'Mahogany, same footprint.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit request' }));

    await vi.waitFor(() => expect(createMock).toHaveBeenCalled());
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ unitId: 101, title: 'Replace front door' }),
    );
    await vi.waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith('/arc-requests?communityId=42&submitted=1'),
    );
  });

  it('explains a missing unit in the same frame instead of showing a form', () => {
    render(<ArcNewRequestPage communityId={42} units={[]} defaultUnitId={null} />);

    expect(screen.getByRole('heading', { level: 1, name: 'New ARC Request' })).toBeVisible();
    expect(screen.getByText("Your account isn't linked to a unit yet")).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to ARC requests' })).toHaveAttribute(
      'href',
      '/arc-requests?communityId=42',
    );
    expect(screen.queryByRole('button', { name: 'Submit request' })).toBeNull();
  });
});
