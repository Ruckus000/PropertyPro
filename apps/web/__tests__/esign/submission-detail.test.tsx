/**
 * SubmissionDetail on the page kit: the title and status word in the header,
 * Download and Cancel as header actions, and the pdfjs viewer loaded on demand.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mocks = vi.hoisted(() => ({
  state: {} as { data?: unknown; isLoading: boolean; error: Error | null },
}));

vi.mock('@/hooks/use-esign-submissions', () => ({
  useEsignSubmission: () => mocks.state,
  useCancelEsignSubmission: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSendEsignReminder: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useFinalizeEsignSubmission: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/use-copy-to-clipboard', () => ({ useCopyToClipboard: () => ({ copy: vi.fn() }) }));
vi.mock('@/components/pdf/pdf-viewer', () => ({
  PdfViewer: (props: { fitToWidth?: boolean }) => (
    <div data-testid="pdf-viewer" data-fit={String(Boolean(props.fitToWidth))} />
  ),
}));

import { SubmissionDetail } from '@/components/esign/submission-detail';

function detail(over: { status?: string; updatedAt?: string; downloadUrl?: string | null; previewPdfUrl?: string | null } = {}) {
  const status = over.status ?? 'pending';
  return {
    submission: {
      id: 7,
      externalId: 'ext-7',
      messageSubject: 'Roof assessment proxy',
      status,
      effectiveStatus: status,
      signingOrder: 'parallel',
      createdAt: '2026-11-01T12:00:00Z',
      expiresAt: null,
      completedAt: null,
      updatedAt: over.updatedAt ?? '2026-11-01T12:00:00Z',
    },
    signers: [],
    events: [],
    previewPdfUrl: over.previewPdfUrl === undefined ? '/api/pdf' : over.previewPdfUrl,
    downloadUrl: over.downloadUrl === undefined ? null : over.downloadUrl,
  };
}

function renderDetail() {
  return render(<SubmissionDetail communityId={3} submissionId={7} />);
}

beforeEach(() => {
  mocks.state = { data: detail(), isLoading: false, error: null };
});

describe('SubmissionDetail frame', () => {
  it('loads the PDF viewer on demand, showing a skeleton first', async () => {
    // A fresh module graph, so a viewer another test already loaded (next/dynamic
    // caches it) cannot make this pass; a static import would render it at once.
    vi.resetModules();
    const { SubmissionDetail: Fresh } = await import('@/components/esign/submission-detail');
    render(<Fresh communityId={3} submissionId={7} />);
    expect(screen.queryByTestId('pdf-viewer')).toBeNull();
    expect(screen.getByRole('status', { name: 'Loading PDF preview' })).toBeDefined();
    // Fit to the card, so a phone does not clip the page.
    expect((await screen.findByTestId('pdf-viewer')).getAttribute('data-fit')).toBe('true');
  });

  it('is a detail page with the subject as its one h1 and the status word beside it', () => {
    const { container } = renderDetail();
    expect(container.querySelector('[data-page-template="detail"]')).not.toBeNull();
    const h1 = screen.getAllByRole('heading', { level: 1 });
    expect(h1).toHaveLength(1);
    expect(h1[0]!.textContent).toBe('Roof assessment proxy');
    const header = container.querySelector('[data-page-header]')!;
    expect(header.textContent).toContain('Pending');
  });

  it('puts Download and Cancel in the header, neither of them a filled primary', () => {
    mocks.state = { data: detail({ downloadUrl: '/dl' }), isLoading: false, error: null };
    const { container } = renderDetail();
    const header = container.querySelector('[data-page-header]')!;
    const download = screen.getByRole('button', { name: /Download Signed Document/ });
    const cancel = screen.getByRole('button', { name: /Cancel Request/ });
    expect(header.contains(download)).toBe(true);
    expect(header.contains(cancel)).toBe(true);
    // The filled primary carries bg-interactive; both of these are outline.
    expect(download.className).not.toContain('bg-interactive');
    expect(cancel.className).not.toContain('bg-interactive');
  });

  it('offers no Cancel once the request is no longer pending', () => {
    mocks.state = { data: detail({ status: 'completed' }), isLoading: false, error: null };
    renderDetail();
    expect(screen.queryByRole('button', { name: /Cancel Request/ })).toBeNull();
  });

  it.each([
    ['a failed finish', { status: 'processing_failed' }],
    ['a finish stuck for an hour', { status: 'processing', updatedAt: new Date(Date.now() - 3_600_000).toISOString() }],
  ])('offers Cancel for %s, so the request has an exit', (_name, over) => {
    mocks.state = { data: detail(over), isLoading: false, error: null };
    renderDetail();
    expect(screen.getByRole('button', { name: /Cancel Request/ })).toBeDefined();
  });

  it('offers no Cancel for a finish that only just started', () => {
    mocks.state = {
      data: detail({ status: 'processing', updatedAt: new Date().toISOString() }),
      isLoading: false,
      error: null,
    };
    renderDetail();
    expect(screen.queryByRole('button', { name: /Cancel Request/ })).toBeNull();
  });

  it('keeps the header while loading and on error', () => {
    mocks.state = { isLoading: true, error: null };
    const { unmount } = renderDetail();
    expect(screen.getByRole('heading', { level: 1, name: 'Submission #7' })).toBeDefined();
    unmount();

    mocks.state = { isLoading: false, error: new Error('Boom') };
    renderDetail();
    expect(screen.getByRole('heading', { level: 1, name: 'Submission #7' })).toBeDefined();
    expect(screen.getByText('Boom')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Back to E-Sign' })).toBeDefined();
  });

  it('says so when there is no PDF', () => {
    mocks.state = { data: detail({ previewPdfUrl: null }), isLoading: false, error: null };
    renderDetail();
    expect(screen.getByText('PDF preview unavailable')).toBeDefined();
  });
});


describe('SubmissionDetail finishing offer', () => {
  it('offers Finish the document on a request whose finish failed, with the reason', () => {
    mocks.state = { data: detail({ status: 'processing_failed' }), isLoading: false, error: null };
    renderDetail();
    expect(screen.getByRole('button', { name: 'Finish the document' })).toBeDefined();
    expect(screen.getByText(/could not be finished/)).toBeDefined();
  });

  it('does not offer it on a request that is simply waiting for signatures', () => {
    renderDetail();
    expect(screen.queryByRole('button', { name: 'Finish the document' })).toBeNull();
  });
});


function signer(id: number, name: string, over: Record<string, unknown> = {}) {
  return {
    id,
    name,
    email: `${name.toLowerCase()}@example.com`,
    role: 'owner',
    status: 'pending',
    slug: `slug-${id}`,
    sortOrder: id,
    reminderCount: 0,
    lastReminderAt: null,
    completedAt: null,
    ...over,
  };
}
function event(id: number, eventType: string, signerId: number | null, at: string, eventData: unknown = null) {
  return { id, eventType, signerId, eventData, createdAt: at };
}
function withPeople(
  signers: unknown[],
  events: unknown[],
  submission: Record<string, unknown> = {},
) {
  const base = detail();
  mocks.state = {
    data: { ...base, submission: { ...base.submission, sendEmail: true, ...submission }, signers, events },
    isLoading: false,
    error: null,
  };
}
const NOT_EMAILED = /Ann may not have received their link\. Copy the link or send a reminder\./;

describe('SubmissionDetail email outcomes', () => {
  it('says so on the signer whose invitation failed, with an icon, and offers the link and a reminder', () => {
    withPeople([signer(1, 'Ann')], [event(1, 'invitation_failed', 1, '2026-11-01T12:00:00Z', { kind: 'created' })]);
    renderDetail();
    const note = screen.getByText(NOT_EMAILED);
    expect(note.querySelector('svg')).not.toBeNull();
    // A warning the sender must act on is never smaller than body text.
    expect(note.className).toMatch(/(^|\s)text-sm(\s|$)/);
    expect(note.className).not.toMatch(/text-xs/);
    expect(screen.getByRole('button', { name: /Copy signing link/ })).toBeDefined();
    expect(screen.getByRole('button', { name: /Send reminder/ })).toBeDefined();
  });

  it('drops the note once a later invitation or reminder went out, and keeps it when an older one did', () => {
    withPeople(
      [signer(1, 'Ann')],
      [
        event(1, 'invitation_failed', 1, '2026-11-01T12:00:00Z'),
        event(2, 'reminder_sent', 1, '2026-11-01T13:00:00Z'),
      ],
    );
    const { unmount } = renderDetail();
    expect(screen.queryByText(NOT_EMAILED)).toBeNull();
    unmount();
    withPeople(
      [signer(1, 'Ann')],
      [
        event(1, 'invitation_sent', 1, '2026-11-01T11:00:00Z'),
        event(2, 'invitation_failed', 1, '2026-11-01T12:00:00Z', { kind: 'turn' }),
      ],
    );
    renderDetail();
    expect(screen.getByText(NOT_EMAILED)).toBeDefined();
  });

  it('does not show the note on another signer, or on one who already signed', () => {
    withPeople(
      [signer(1, 'Ann', { status: 'completed' }), signer(2, 'Bo')],
      [event(1, 'invitation_failed', 1, '2026-11-01T12:00:00Z')],
    );
    renderDetail();
    expect(screen.queryByText(/may not have received their link/)).toBeNull();
  });

  it('names the signer on timeline lines, quotes a decline reason, and words the new event types', () => {
    withPeople(
      [signer(1, 'Ann'), signer(2, 'Bo')],
      [
        event(1, 'invitation_sent', 1, '2026-11-01T12:00:00Z', { kind: 'created' }),
        event(2, 'invitation_sent', 2, '2026-11-01T12:01:00Z', { kind: 'turn' }),
        event(3, 'invitation_failed', 2, '2026-11-01T12:02:00Z', { kind: 'turn' }),
        event(4, 'declined', 1, '2026-11-01T12:03:00Z', { reason: 'Wrong unit' }),
        event(5, 'notice_sent', 2, '2026-11-01T12:04:00Z', { kind: 'declined' }),
        event(6, 'notice_sent', null, '2026-11-01T12:05:00Z', { kind: 'sender_declined' }),
        event(7, 'notice_failed', 1, '2026-11-01T12:06:00Z', { kind: 'completed' }),
        event(8, 'signed_copy_downloaded', 1, '2026-11-01T12:07:00Z'),
      ],
    );
    renderDetail();
    const timeline = screen.getByText('Activity Timeline').closest('div')!;
    const text = timeline.textContent ?? '';
    expect(text).toContain('Invitation emailed to Ann');
    expect(text).toContain('Invitation emailed to Bo when it was their turn');
    expect(text).toContain('Invitation to Bo may not have been sent');
    expect(text).not.toMatch(/We could not email/);
    expect(text).toContain('Declined by Ann');
    expect(within(timeline).getByText('\u201cWrong unit\u201d')).toBeDefined();
    expect(text).toContain('Decline notice sent to Bo');
    expect(text).toContain('Decline notice sent to the sender');
    expect(text).toContain('The completion email to Ann may not have been sent');
    expect(text).toContain('Ann downloaded their signed copy');
    expect(text).not.toMatch(/Invitation Sent|Notice Sent|Notice Failed/);
  });

  it('tells the canceler who will be emailed when the request sends email, and that nobody will when it does not', async () => {
    const user = userEvent.setup();
    withPeople([signer(1, 'Ann')], []);
    const { unmount } = renderDetail();
    await user.click(screen.getByRole('button', { name: /Cancel Request/ }));
    expect(screen.getByRole('alertdialog').textContent).toMatch(/Signers whose turn has come will be emailed that it was canceled\./);
    unmount();
    withPeople([signer(1, 'Ann')], [], { sendEmail: false });
    renderDetail();
    await user.click(screen.getByRole('button', { name: /Cancel Request/ }));
    const text = screen.getByRole('alertdialog').textContent ?? '';
    expect(text).toMatch(/Nobody will be emailed/);
    expect(text).not.toMatch(/emailed that it was canceled/);
  });
});
