/**
 * SubmissionDetail on the page kit: the title and status word in the header,
 * Download and Cancel as header actions, and the pdfjs viewer loaded on demand.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render as rtlRender, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { ApiRequestError } from '@/lib/api/request-json';

const mocks = vi.hoisted(() => ({
  state: {} as { data?: unknown; isLoading: boolean; error: Error | null; refetch?: () => void },
  requestJson: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  copy: vi.fn(),
}));

// The mutations are the real ones; only the network and the detail query are replaced.
vi.mock('@/hooks/use-esign-submissions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/use-esign-submissions')>()),
  useEsignSubmission: () => mocks.state,
}));
vi.mock('@/lib/api/request-json', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/request-json')>()),
  requestJson: (...args: unknown[]) => mocks.requestJson(...args),
}));
vi.mock('sonner', () => ({ toast: mocks.toast }));
vi.mock('@/hooks/use-copy-to-clipboard', () => ({
  useCopyToClipboard: () => ({ copy: mocks.copy, copied: false }),
}));
vi.mock('@/components/pdf/pdf-viewer', () => ({
  PdfViewer: (props: { fitToWidth?: boolean }) => (
    <div data-testid="pdf-viewer" data-fit={String(Boolean(props.fitToWidth))} />
  ),
}));

import { SubmissionDetail } from '@/components/esign/submission-detail';

function render(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return rtlRender(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

function detail(
  over: {
    status?: string;
    updatedAt?: string;
    downloadUrl?: string | null;
    previewPdfUrl?: string | null;
    canManage?: boolean;
  } = {},
) {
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
      sendEmail: true,
      requireCode: false,
      updatedAt: over.updatedAt ?? '2026-11-01T12:00:00Z',
    },
    signers: [],
    events: [],
    previewPdfUrl: over.previewPdfUrl === undefined ? '/api/pdf' : over.previewPdfUrl,
    downloadUrl: over.downloadUrl === undefined ? null : over.downloadUrl,
    sourcePdfUrl: null,
    canManage: over.canManage ?? true,
  };
}

function renderDetail() {
  return render(<SubmissionDetail communityId={3} submissionId={7} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requestJson.mockReset();
  mocks.state = { data: detail(), isLoading: false, error: null };
});

describe('a signer on the request page', () => {
  it('is given their role in words, not the stored key', () => {
    mocks.state = {
      data: {
        ...detail(),
        signers: [
          {
            id: 4, name: 'Cara Cruz', email: 'cara@example.com', role: 'co_owner', status: 'pending',
            sortOrder: 0, reminderCount: 0, lastReminderAt: null, completedAt: null,
            codeState: 'none', codeWaived: false,
          },
        ],
      },
      isLoading: false,
      error: null,
    };
    renderDetail();
    expect(screen.getByText(/^Role: Co owner/)).toBeDefined();
    expect(screen.queryByText(/co_owner/)).toBeNull();
  });
});

describe('SubmissionDetail frame', () => {
  it('loads the PDF viewer on demand, showing a skeleton first', async () => {
    // A fresh module graph, so a viewer another test already loaded (next/dynamic
    // caches it) cannot make this pass; a static import would render it at once.
    vi.resetModules();
    const { SubmissionDetail: Fresh } = await import('@/components/esign/submission-detail');
    const rq = await import('@tanstack/react-query');
    rtlRender(
      <rq.QueryClientProvider client={new rq.QueryClient()}>
        <Fresh communityId={3} submissionId={7} />
      </rq.QueryClientProvider>,
    );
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
    expect(screen.getByRole('heading', { level: 1, name: 'Request #7' })).toBeDefined();
    unmount();

    mocks.state = { isLoading: false, error: new Error('Boom') };
    renderDetail();
    expect(screen.getByRole('heading', { level: 1, name: 'Request #7' })).toBeDefined();
    expect(screen.getByText("We couldn't load this request. Please try again.")).toBeDefined();
    expect(screen.getByRole('link', { name: 'Back to E-Sign' })).toBeDefined();
  });

  it('says so when there is no PDF', () => {
    mocks.state = { data: detail({ previewPdfUrl: null }), isLoading: false, error: null };
    renderDetail();
    expect(screen.getByText('PDF preview unavailable')).toBeDefined();
  });
});


describe('SubmissionDetail finishing offer', () => {
  it('offers Finish the Document on a request whose finish failed, with the reason', () => {
    mocks.state = { data: detail({ status: 'processing_failed' }), isLoading: false, error: null };
    renderDetail();
    expect(screen.getByRole('button', { name: 'Finish the Document' })).toBeDefined();
    expect(screen.getByText(/could not be finished/)).toBeDefined();
  });

  it('does not offer it on a request that is simply waiting for signatures', () => {
    renderDetail();
    expect(screen.queryByRole('button', { name: 'Finish the Document' })).toBeNull();
  });
});


function signer(id: number, name: string, over: Record<string, unknown> = {}) {
  return {
    id,
    name,
    email: `${name.toLowerCase()}@example.com`,
    role: 'owner',
    status: 'pending',
    codeWaived: false,
    codeState: 'none',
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
const NOT_EMAILED = /Ann may not have received their link\. Resend the invitation or copy the link\./;

describe('SubmissionDetail email outcomes', () => {
  it('says so on the signer whose invitation failed, with an icon, and offers the link and a reminder', () => {
    withPeople([signer(1, 'Ann')], [event(1, 'invitation_failed', 1, '2026-11-01T12:00:00Z', { kind: 'created' })]);
    renderDetail();
    const note = screen.getByText(NOT_EMAILED);
    expect(note.querySelector('svg')).not.toBeNull();
    // A warning the sender must act on is never smaller than body text.
    expect(note.className).toMatch(/(^|\s)text-sm(\s|$)/);
    expect(note.className).not.toMatch(/text-xs/);
    expect(screen.getByRole('button', { name: 'Copy Link' })).toBeDefined();
    // The invitation failed, so the useful verb is sending it again.
    expect(screen.getByRole('button', { name: 'Resend Invitation' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Send Reminder' })).toBeNull();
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

  it('words paper, consent, completion and failure, and says where a signer acted from', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
    withPeople(
      [signer(1, 'Ann'), signer(2, 'Bo')],
      [
        { ...event(1, 'signer_completed', 1, '2026-11-01T12:00:00Z', {}), ipAddress: '203.0.113.7', userAgent: iphone },
        { ...event(2, 'consent_given', 1, '2026-11-01T12:00:00Z', {}), ipAddress: '203.0.113.7', userAgent: iphone },
        event(3, 'declined', 2, '2026-11-01T12:03:00Z', { reason: 'Call me', paper: true }),
        event(4, 'submission_processing_failed', null, '2026-11-01T12:04:00Z', {}),
        event(5, 'submission_completed', null, '2026-11-01T12:05:00Z', {}),
      ],
    );
    renderDetail();
    const timeline = screen.getByText('Activity Timeline').closest('div')!;
    const text = timeline.textContent ?? '';
    expect(text).toContain('Ann agreed to sign electronically');
    expect(text).toContain('Bo chose to sign on paper instead');
    expect(within(timeline).getByText('\u201cCall me\u201d')).toBeDefined();
    expect(text).toContain('The signed document could not be created');
    expect(text).toContain('Everyone signed, and the signed document was created');
    // Once, on the signature; consent is the same moment and is not repeated.
    expect(within(timeline).getAllByText('From IP 203.0.113.7, Safari on iPhone')).toHaveLength(1);
    expect(text).not.toMatch(/Submission Completed|Consent Given|Submission Processing Failed/);
  });

  it('shows the signed file\'s SHA-256 once it exists, and only then', () => {
    withPeople([], [], { status: 'completed', effectiveStatus: 'completed', documentHash: 'ab'.repeat(32) });
    renderDetail();
    expect(screen.getByText('ab'.repeat(32))).toBeDefined();
    expect(screen.getByLabelText('Choose a PDF to compare')).toBeDefined();

    withPeople([], [], { documentHash: null });
    renderDetail();
    expect(screen.getAllByText('Check a copy')).toHaveLength(1);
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


// ---------------------------------------------------------------------------
// What the sender can do
// ---------------------------------------------------------------------------

const ok = (data: unknown = { success: true }) => Promise.resolve(data);
function lastCall() {
  const call = mocks.requestJson.mock.calls.at(-1) as [string, { method: string; body: string }];
  return { url: call[0], method: call[1].method, body: JSON.parse(call[1].body) as Record<string, unknown> };
}
function postedTo(fragment: string) {
  return mocks.requestJson.mock.calls.filter((c) => String(c[0]).includes(fragment));
}

describe('Copy Link', () => {
  it('asks first, in words that depend on the emailed code, and requests nothing until confirmed', async () => {
    const user = userEvent.setup();
    withPeople([signer(1, 'Ann')], []);
    const { unmount } = renderDetail();
    await user.click(screen.getByRole('button', { name: 'Copy Link' }));
    const dialog = screen.getByRole('dialog', { name: "Get Ann's signing link?" });
    expect(dialog.textContent).toContain(
      "Anyone with this link can open the document and sign as Ann. Getting it is recorded on this request.",
    );
    expect(mocks.requestJson).not.toHaveBeenCalled();
    unmount();

    withPeople([signer(1, 'Ann')], [], { requireCode: true });
    renderDetail();
    await user.click(screen.getByRole('button', { name: 'Copy Link' }));
    expect(screen.getByRole('dialog').textContent).toContain(
      'Anyone with this link can open the document, after entering the code we email to ann@example.com. Getting it is recorded on this request.',
    );
  });

  it('says it needs only the link for a signer who was let through, even when codes are on', async () => {
    const user = userEvent.setup();
    withPeople([signer(1, 'Ann', { codeWaived: true })], [], { requireCode: true });
    renderDetail();
    await user.click(screen.getByRole('button', { name: 'Copy Link' }));
    expect(screen.getByRole('dialog').textContent).toContain('open the document and sign as Ann');
  });

  it('shows the link in a read-only box after the server answers, and gives focus back on Done', async () => {
    const user = userEvent.setup();
    mocks.requestJson.mockReturnValue(ok({ url: 'https://app.test/sign/ext-7/abc' }));
    withPeople([signer(1, 'Ann')], []);
    renderDetail();
    const opener = screen.getByRole('button', { name: 'Copy Link' });
    await user.click(opener);
    await user.click(screen.getByRole('button', { name: 'Get Link' }));

    const box = await screen.findByRole('textbox', { name: 'Signing link for Ann' });
    expect(box).toHaveValue('https://app.test/sign/ext-7/abc');
    expect(box).toHaveAttribute('readonly');
    // The button that was pressed is gone; focus is on what it gave them.
    expect(box).toHaveFocus();
    expect(lastCall()).toMatchObject({
      url: '/api/v1/esign/submissions/7/signers/1/link',
      method: 'POST',
      body: { communityId: 3 },
    });
    // The copy waits for its own click.
    expect(mocks.copy).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(mocks.copy).toHaveBeenCalledWith('https://app.test/sign/ext-7/abc', expect.any(String));

    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('keeps the dialog open and says what happened when the server refuses', async () => {
    const user = userEvent.setup();
    mocks.requestJson.mockRejectedValue(new ApiRequestError('Nothing was shared. The request is closed.', { status: 409 }));
    withPeople([signer(1, 'Ann')], []);
    renderDetail();
    await user.click(screen.getByRole('button', { name: 'Copy Link' }));
    await user.click(screen.getByRole('button', { name: 'Get Link' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Nothing was shared. The request is closed.');
    expect(screen.getByRole('dialog')).toBeDefined();
    expect(screen.queryByRole('textbox', { name: /Signing link/ })).toBeNull();
  });

  it('no longer offers the raw link or an Open signing page button', () => {
    withPeople([signer(1, 'Ann')], []);
    renderDetail();
    expect(screen.queryByText(/Open signing page/)).toBeNull();
    expect(document.body.textContent).not.toMatch(/\/sign\//);
  });
});

describe('the actions on a signer', () => {
  it('shows one or two buttons and keeps the rest in a menu named for the signer', async () => {
    const user = userEvent.setup();
    withPeople([signer(1, 'Ann')], [], { requireCode: true });
    renderDetail();
    expect(screen.getByRole('button', { name: 'Copy Link' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Send Reminder' })).toBeDefined();
    expect(screen.queryByRole('menuitem')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'More actions for Ann' }));
    const items = screen.getAllByRole('menuitem').map((i) => i.textContent);
    expect(items).toEqual(['Correct Details', 'Send New Code', 'Let Through Without Code']);
  });

  it('sends a reminder for that signer', async () => {
    const user = userEvent.setup();
    mocks.requestJson.mockReturnValue(ok());
    withPeople([signer(1, 'Ann')], []);
    renderDetail();
    await user.click(screen.getByRole('button', { name: 'Send Reminder' }));
    expect(lastCall()).toMatchObject({
      url: '/api/v1/esign/submissions/7/remind',
      body: { communityId: 3, signerId: 1 },
    });
  });

  it('resends the invitation when the last one failed', async () => {
    const user = userEvent.setup();
    mocks.requestJson.mockReturnValue(ok());
    withPeople([signer(1, 'Ann')], [event(1, 'invitation_failed', 1, '2026-11-01T12:00:00Z')]);
    renderDetail();
    await user.click(screen.getByRole('button', { name: 'Resend Invitation' }));
    expect(lastCall()).toMatchObject({
      url: '/api/v1/esign/submissions/7/signers/1/resend',
      body: { communityId: 3 },
    });
  });

  it('gives focus back to the menu button after a dialog opened from the menu closes', async () => {
    const user = userEvent.setup();
    withPeople([signer(1, 'Ann')], []);
    renderDetail();
    const menu = screen.getByRole('button', { name: 'More actions for Ann' });
    await user.click(menu);
    await user.click(screen.getByRole('menuitem', { name: 'Correct Details' }));
    expect(screen.getByRole('dialog', { name: /Correct Ann/ })).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Go Back' }));
    await waitFor(() => expect(menu).toHaveFocus());
  });
});

describe('Correct Details', () => {
  async function openCorrect() {
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More actions for Ann' }));
    await user.click(screen.getByRole('menuitem', { name: 'Correct Details' }));
    return user;
  }

  it('starts from what is saved and cannot be saved until something changes', async () => {
    withPeople([signer(1, 'Ann')], []);
    renderDetail();
    await openCorrect();
    expect(screen.getByLabelText('Name')).toHaveValue('Ann');
    expect(screen.getByLabelText('Email')).toHaveValue('ann@example.com');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('says the old link stops working, and that a new one is emailed when it is their turn', async () => {
    withPeople([signer(1, 'Ann')], []);
    renderDetail();
    const user = await openCorrect();
    await user.clear(screen.getByLabelText('Email'));
    await user.type(screen.getByLabelText('Email'), 'ann@new.org');
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('The link we sent to ann@example.com stops working, and their reminders and any code start over.');
    expect(dialog.textContent).toContain('We email a new one to the new address.');
  });

  it('says nobody is emailed when the request does not send email', async () => {
    withPeople([signer(1, 'Ann')], [], { sendEmail: false });
    renderDetail();
    const user = await openCorrect();
    await user.clear(screen.getByLabelText('Email'));
    await user.type(screen.getByLabelText('Email'), 'ann@new.org');
    expect(screen.getByRole('dialog').textContent).toContain(
      'Nobody is emailed. Copy the new link and send it yourself.',
    );
  });

  it('sends only what changed, and reports an email that did not go out as a warning', async () => {
    mocks.requestJson.mockReturnValue(ok({ success: true, emailed: false }));
    withPeople([signer(1, 'Ann')], []);
    renderDetail();
    const user = await openCorrect();
    await user.clear(screen.getByLabelText('Email'));
    await user.type(screen.getByLabelText('Email'), 'ann@new.org');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.toast.warning).toHaveBeenCalled());
    expect(lastCall()).toMatchObject({
      url: '/api/v1/esign/submissions/7/signers/1',
      method: 'PATCH',
      body: { communityId: 3, email: 'ann@new.org' },
    });
    expect(lastCall().body).not.toHaveProperty('name');
    expect(mocks.toast.success).not.toHaveBeenCalled();
    expect(String(mocks.toast.warning.mock.calls[0]![0])).toMatch(/could not send/);
  });

  it('keeps what was typed and says why when the save is refused', async () => {
    mocks.requestJson.mockRejectedValue(new ApiRequestError('That address is already on this request.', { status: 409 }));
    withPeople([signer(1, 'Ann')], []);
    renderDetail();
    const user = await openCorrect();
    await user.clear(screen.getByLabelText('Name'));
    await user.type(screen.getByLabelText('Name'), 'Anne');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toBe('That address is already on this request.');
    expect(screen.getByLabelText('Name')).toHaveValue('Anne');
  });
});

describe('the emailed code on a signer', () => {
  it.each([
    ['none', false, 'Needs to enter a code'],
    ['sent', false, 'Code sent'],
    ['verified', false, 'Code entered'],
    ['locked_out', false, 'Locked after too many tries'],
    ['none', true, 'Let through without a code'],
  ] as const)('reads %s (waived %s) as "%s"', (codeState, codeWaived, words) => {
    withPeople([signer(1, 'Ann', { codeState, codeWaived })], [], { requireCode: true });
    renderDetail();
    expect(screen.getByText(words)).toBeDefined();
  });

  it('shows no code controls when the request does not ask for one', async () => {
    const user = userEvent.setup();
    withPeople([signer(1, 'Ann')], []);
    renderDetail();
    expect(screen.queryByText(/Needs to enter a code/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'More actions for Ann' }));
    expect(screen.queryByRole('menuitem', { name: /Code/ })).toBeNull();
  });

  it('sends a new code and says where it went', async () => {
    const user = userEvent.setup();
    mocks.requestJson.mockReturnValue(ok({ success: true, sentTo: 'a**@example.com' }));
    withPeople([signer(1, 'Ann')], [], { requireCode: true });
    renderDetail();
    await user.click(screen.getByRole('button', { name: 'More actions for Ann' }));
    await user.click(screen.getByRole('menuitem', { name: 'Send New Code' }));
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith('A new code was sent to a**@example.com.'));
    expect(lastCall()).toMatchObject({
      url: '/api/v1/esign/submissions/7/signers/1/code',
      body: { communityId: 3, action: 'resend' },
    });
  });

  it('lets someone through only after saying what that means, with an optional reason', async () => {
    const user = userEvent.setup();
    mocks.requestJson.mockReturnValue(ok({ success: true, sentTo: null }));
    withPeople([signer(1, 'Ann')], [], { requireCode: true });
    renderDetail();
    await user.click(screen.getByRole('button', { name: 'More actions for Ann' }));
    await user.click(screen.getByRole('menuitem', { name: 'Let Through Without Code' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Ann will be able to open and sign with the link alone. This is recorded.');
    expect(mocks.requestJson).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Reason (kept on the record)'), 'Phone call, no email access');
    await user.click(screen.getByRole('button', { name: 'Let Through' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(lastCall()).toMatchObject({
      url: '/api/v1/esign/submissions/7/signers/1/code',
      body: { communityId: 3, action: 'waive', reason: 'Phone call, no email access' },
    });
  });

  it('asks for the code again once someone was let through', async () => {
    const user = userEvent.setup();
    mocks.requestJson.mockReturnValue(ok({ success: true, sentTo: null }));
    withPeople([signer(1, 'Ann', { codeWaived: true })], [], { requireCode: true });
    renderDetail();
    await user.click(screen.getByRole('button', { name: 'More actions for Ann' }));
    expect(screen.queryByRole('menuitem', { name: 'Let Through Without Code' })).toBeNull();
    await user.click(screen.getByRole('menuitem', { name: 'Ask for Code Again' }));
    await waitFor(() => expect(mocks.requestJson).toHaveBeenCalled());
    expect(lastCall().body).toMatchObject({ action: 'require' });
  });
});

describe('the request details', () => {
  it('reads the signing order in words', () => {
    withPeople([signer(1, 'Ann')], [], { signingOrder: 'sequential' });
    const { unmount } = renderDetail();
    expect(screen.getByText('One after another')).toBeDefined();
    expect(screen.queryByText('sequential')).toBeNull();
    unmount();
    withPeople([signer(1, 'Ann')], []);
    renderDetail();
    expect(screen.getByText('Everyone at once')).toBeDefined();
  });

  it('asks before turning the emailed code on, and only moves once the server agrees', async () => {
    const user = userEvent.setup();
    mocks.requestJson.mockReturnValue(ok());
    withPeople([signer(1, 'Ann')], []);
    renderDetail();
    expect(screen.getByRole('switch', { name: 'Emailed code' })).toHaveAttribute('aria-checked', 'false');
    await user.click(screen.getByRole('switch', { name: 'Emailed code' }));
    expect(screen.getByRole('alertdialog').textContent).toContain(
      'Each person who has not signed must enter a code we email them before they can open the document, unless you let them through.',
    );
    expect(mocks.requestJson).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Turn On' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(lastCall()).toMatchObject({
      url: '/api/v1/esign/submissions/7',
      method: 'PATCH',
      body: { communityId: 3, requireCode: true },
    });
  });

  it('says what turning it off opens up, and stays open with the reason when refused', async () => {
    const user = userEvent.setup();
    mocks.requestJson.mockRejectedValue(new ApiRequestError('Try again in a moment.', { status: 503 }));
    withPeople([signer(1, 'Ann')], [], { requireCode: true });
    renderDetail();
    await user.click(screen.getByRole('switch', { name: 'Emailed code' }));
    expect(screen.getByRole('alertdialog').textContent).toContain("Anyone with a signer's link can open and sign.");
    await user.click(screen.getByRole('button', { name: 'Turn Off' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Try again in a moment.');
    expect(screen.getByRole('alertdialog')).toBeDefined();
  });

  it('changes the expiration to the end of the chosen day, or removes it', async () => {
    const user = userEvent.setup();
    mocks.requestJson.mockReturnValue(ok());
    withPeople([signer(1, 'Ann')], []);
    renderDetail();
    await user.click(screen.getByRole('button', { name: 'Change Expiration' }));
    const input = screen.getByLabelText('Expires at the end of') as HTMLInputElement;
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const asInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    expect(input.min).toBe(asInput(tomorrow));
    // The server refuses more than 365 days out, and the end of day 364 is the last whole day inside it.
    expect(input.max).toBe(asInput(new Date(Date.now() + 364 * 24 * 60 * 60 * 1000)));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    // A request with no expiration starts with "Does not expire" ticked.
    await user.click(screen.getByRole('checkbox', { name: 'Does not expire' }));
    fireEvent.change(input, { target: { value: asInput(new Date(Date.now() + 400 * 24 * 60 * 60 * 1000)) } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    const chosen = new Date(Date.now() + 100 * 24 * 60 * 60 * 1000);
    fireEvent.change(input, { target: { value: asInput(chosen) } });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.requestJson).toHaveBeenCalled());
    expect(lastCall().body).toEqual({
      communityId: 3,
      expiresAt: new Date(chosen.getFullYear(), chosen.getMonth(), chosen.getDate(), 23, 59, 59, 999).toISOString(),
    });
  });

  it('removes the expiration with Does not expire', async () => {
    const user = userEvent.setup();
    mocks.requestJson.mockReturnValue(ok());
    const base = detail();
    mocks.state = {
      data: { ...base, submission: { ...base.submission, expiresAt: '2031-03-09T12:00:00Z' } },
      isLoading: false,
      error: null,
    };
    renderDetail();
    await user.click(screen.getByRole('button', { name: 'Change Expiration' }));
    await user.click(screen.getByRole('checkbox', { name: 'Does not expire' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.requestJson).toHaveBeenCalled());
    expect(lastCall().body).toEqual({ communityId: 3, expiresAt: null });
  });

  it('is the primary way back on an expired request, and says who is emailed', async () => {
    const user = userEvent.setup();
    mocks.state = { data: detail({ status: 'expired' }), isLoading: false, error: null };
    const { container } = renderDetail();
    const header = container.querySelector('[data-page-header]')!;
    const change = screen.getByRole('button', { name: 'Change Expiration' });
    expect(header.contains(change)).toBe(true);
    expect(change.className).toContain('bg-interactive');
    await user.click(change);
    expect(screen.getByRole('dialog').textContent).toContain('Signers whose turn it is will be emailed.');
  });
});

describe('Cancel Request', () => {
  it('is offered on an expired request too', () => {
    mocks.state = { data: detail({ status: 'expired' }), isLoading: false, error: null };
    renderDetail();
    expect(screen.getByRole('button', { name: /Cancel Request/ })).toBeDefined();
  });

  it('takes an optional reason, with a helper that follows whether signers are emailed', async () => {
    const user = userEvent.setup();
    withPeople([signer(1, 'Ann')], []);
    const { unmount } = renderDetail();
    await user.click(screen.getByRole('button', { name: /Cancel Request/ }));
    const reason = screen.getByLabelText('Reason (optional)') as HTMLTextAreaElement;
    expect(reason.maxLength).toBe(1000);
    expect(screen.getByText('Signers will be shown this.')).toBeDefined();
    unmount();

    withPeople([signer(1, 'Ann')], [], { sendEmail: false });
    renderDetail();
    await user.click(screen.getByRole('button', { name: /Cancel Request/ }));
    expect(screen.getByText('Kept on the record and shown to signers who open their link.')).toBeDefined();
  });

  it('sends the reason, and does not close until the server has answered', async () => {
    const user = userEvent.setup();
    let release: (v: unknown) => void = () => {};
    mocks.requestJson.mockReturnValue(new Promise((resolve) => (release = resolve)));
    withPeople([signer(1, 'Ann')], []);
    renderDetail();
    await user.click(screen.getByRole('button', { name: /Cancel Request/ }));
    await user.type(screen.getByLabelText('Reason (optional)'), 'Wrong unit');
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel Request' }));

    expect(lastCall()).toMatchObject({
      url: '/api/v1/esign/submissions/7/cancel',
      body: { communityId: 3, reason: 'Wrong unit' },
    });
    // Still open while it is working.
    expect(screen.getByRole('alertdialog')).toBeDefined();
    release({ success: true });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });

  it('stays open with the reason when the server refuses', async () => {
    const user = userEvent.setup();
    mocks.requestJson.mockRejectedValue(new ApiRequestError('This request already finished.', { status: 409 }));
    withPeople([signer(1, 'Ann')], []);
    renderDetail();
    await user.click(screen.getByRole('button', { name: /Cancel Request/ }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel Request' }));
    expect((await screen.findByRole('alert')).textContent).toBe('This request already finished.');
    expect(screen.getByRole('alertdialog')).toBeDefined();
  });
});

describe('someone who signed and is locked out of their copy', () => {
  it('can be sent a code or let through from a completed request', async () => {
    const user = userEvent.setup();
    withPeople([signer(1, 'Ann', { status: 'completed', codeState: 'locked_out' })], [], {
      requireCode: true, status: 'completed', effectiveStatus: 'completed',
      completedAt: new Date(Date.now() - 29 * 86_400_000).toISOString(),
    });
    renderDetail();
    expect(screen.getByText('Locked after too many tries')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'More actions for Ann' }));
    expect(screen.getByRole('menuitem', { name: 'Send New Code' })).toBeDefined();
    expect(screen.getByRole('menuitem', { name: 'Let Through Without Code' })).toBeDefined();
    expect(screen.queryByRole('menuitem', { name: 'Correct Details' })).toBeNull();
  });

  it('is offered nothing once the 30 days for their copy are over, since the server would refuse', () => {
    withPeople([signer(1, 'Ann', { status: 'completed', codeState: 'locked_out' })], [], {
      requireCode: true, status: 'completed', effectiveStatus: 'completed',
      completedAt: new Date(Date.now() - 31 * 86_400_000).toISOString(),
    });
    renderDetail();
    expect(screen.queryByText('Locked after too many tries')).toBeNull();
    expect(screen.queryByRole('button', { name: 'More actions for Ann' })).toBeNull();
  });
});

describe('the expiration', () => {
  it('says how much time is left beside the date, and that there is none when it does not expire', () => {
    withPeople([], [], { expiresAt: new Date(Date.now() + 3 * 86_400_000 + 60_000).toISOString() });
    const { unmount } = renderDetail();
    expect(screen.getByText('3 days left')).toBeDefined();
    unmount();
    withPeople([], []);
    renderDetail();
    expect(screen.getByText('Does not expire')).toBeDefined();
  });
});

describe('while an answer is on its way', () => {
  // Closing then would leave a refusal with nowhere to be read, and it would look like a yes.
  it.each([
    ['cancel', /Cancel Request/, 'alertdialog', async (user: ReturnType<typeof userEvent.setup>) =>
      user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel Request' }))],
    ['correct', 'More actions for Ann', 'dialog', async (user: ReturnType<typeof userEvent.setup>) => {
      await user.type(screen.getByLabelText('Name'), 'a');
      await user.click(screen.getByRole('button', { name: 'Save' }));
    }],
    ['waive', 'More actions for Ann', 'dialog', async (user: ReturnType<typeof userEvent.setup>) =>
      user.click(screen.getByRole('button', { name: 'Let Through' }))],
    // Getting a link is recorded when the server answers, so the manager stays to see it.
    ['link', 'Copy Link', 'dialog', async (user: ReturnType<typeof userEvent.setup>) =>
      user.click(screen.getByRole('button', { name: 'Get Link' }))],
    ['expiry', 'Change Expiration', 'dialog', async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(screen.getByRole('checkbox', { name: 'Does not expire' }));
      await user.click(screen.getByRole('button', { name: 'Save' }));
    }],
  ] as const)('Escape does not close the %s dialog', async (kind, opener, role, submit) => {
    const user = userEvent.setup();
    let refuse: (e: unknown) => void = () => {};
    mocks.requestJson.mockReturnValue(new Promise((_resolve, reject) => (refuse = reject)));
    withPeople([signer(1, 'Ann')], [], { requireCode: true, expiresAt: '2031-03-09T12:00:00Z' });
    renderDetail();
    await user.click(screen.getByRole('button', { name: opener }));
    if (kind === 'correct') await user.click(screen.getByRole('menuitem', { name: 'Correct Details' }));
    if (kind === 'waive') await user.click(screen.getByRole('menuitem', { name: 'Let Through Without Code' }));
    await submit(user);
    await waitFor(() => expect(mocks.requestJson).toHaveBeenCalled());
    await user.keyboard('{Escape}');
    expect(screen.getByRole(role)).toBeDefined();
    refuse(new ApiRequestError('They have already signed.', { status: 422 }));
    expect((await screen.findByRole('alert')).textContent).toBe('They have already signed.');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole(role)).toBeNull());
  });
});

describe('correcting someone whose turn has not come', () => {
  it('says the new address is emailed at their turn, not that nobody is', async () => {
    const user = userEvent.setup();
    withPeople([signer(1, 'Ann', { sortOrder: 0 }), signer(2, 'Bob', { sortOrder: 1 })], [], { signingOrder: 'sequential' });
    renderDetail();
    await user.click(screen.getByRole('button', { name: 'More actions for Bob' }));
    await user.click(screen.getByRole('menuitem', { name: 'Correct Details' }));
    await user.clear(screen.getByLabelText('Email'));
    await user.type(screen.getByLabelText('Email'), 'bobby@example.com');
    expect(screen.getByRole('dialog').textContent).toContain('The new address is emailed when it is their turn.');
  });
});

describe('Send Again', () => {
  it.each(['declined', 'cancelled', 'expired'])('goes to the builder from a %s request', (status) => {
    mocks.state = { data: detail({ status }), isLoading: false, error: null };
    renderDetail();
    expect(screen.getByRole('link', { name: /Send Again/ })).toHaveAttribute(
      'href',
      '/esign/submissions/new?communityId=3&fromRequestId=7',
    );
  });

  it('is not offered on a request still out or one that finished', () => {
    renderDetail();
    expect(screen.queryByRole('link', { name: /Send Again/ })).toBeNull();
  });

  it("reopens a starter form's own page, never the builder with its old PDF", () => {
    const data = detail({ status: 'declined' });
    mocks.state = {
      data: {
        ...data,
        events: [{ id: 1, eventType: 'created', eventData: { starter: { key: 'pet-registration', unit: '304', details: {} } }, createdAt: '2026-11-01T12:00:00Z' }],
      },
      isLoading: false,
      error: null,
    };
    renderDetail();
    expect(screen.getByRole('link', { name: /Send Again/ })).toHaveAttribute(
      'href',
      '/esign/templates/starter/pet-registration?communityId=3&fromRequestId=7',
    );
  });
});

describe('after the plan lost E-Sign', () => {
  it('says so, and offers only to view, download and cancel', () => {
    mocks.state = {
      data: detail({ canManage: false, downloadUrl: '/dl' }),
      isLoading: false,
      error: null,
    };
    const base = mocks.state.data as ReturnType<typeof detail>;
    mocks.state.data = {
      ...base,
      submission: { ...base.submission, requireCode: true },
      signers: [signer(1, 'Ann')],
      events: [event(1, 'invitation_failed', 1, '2026-11-01T12:00:00Z')],
    };
    renderDetail();
    expect(
      screen.getByText(
        'You can still view, download, finish and cancel requests that are already out, and signers can still sign them.',
      ),
    ).toBeDefined();
    for (const name of [
      'Copy Link',
      'Send Reminder',
      'Resend Invitation',
      'Change Expiration',
      'Send Again',
      'More actions for Ann',
    ]) {
      expect(screen.queryByRole('button', { name }), name).toBeNull();
      expect(screen.queryByRole('link', { name }), name).toBeNull();
    }
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByRole('button', { name: /Download Signed Document/ })).toBeDefined();
    expect(screen.getByRole('button', { name: /Cancel Request/ })).toBeDefined();
  });

  it('keeps Finish the Document for a request that needs it', () => {
    mocks.state = { data: detail({ canManage: false, status: 'processing_failed' }), isLoading: false, error: null };
    renderDetail();
    expect(screen.getByRole('button', { name: 'Finish the Document' })).toBeDefined();
  });

  it('offers no Change Expiration on an expired request either', () => {
    mocks.state = { data: detail({ canManage: false, status: 'expired' }), isLoading: false, error: null };
    renderDetail();
    expect(screen.queryByRole('button', { name: 'Change Expiration' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Send Again/ })).toBeNull();
  });

  it('shows no banner while the plan has E-Sign', () => {
    renderDetail();
    expect(screen.queryByText(/E-Sign is not part of your current plan/)).toBeNull();
  });
});

describe('Not signed', () => {
  it('reads Not signed, not Pending, for a signer on a canceled request', () => {
    withPeople([signer(1, 'Ann')], [], { status: 'cancelled', effectiveStatus: 'cancelled' });
    renderDetail();
    expect(screen.getByText('Not signed')).toBeDefined();
    expect(screen.queryByText('Pending', { selector: '[data-status-glyph] *' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copy Link' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'More actions for Ann' })).toBeNull();
  });
});

describe('the activity timeline, for what the sender can now do', () => {
  it('names the person and the actor, and quotes reasons', () => {
    const at = (n: number) => `2026-11-01T12:0${n}:00Z`;
    withPeople(
      [signer(1, 'Ann')],
      [
        { ...event(1, 'code_waived', 1, at(1), { by: 'u1', reason: 'Phone call' }), actorName: 'Pat Lee' },
        { ...event(2, 'link_revealed', 1, at(2), { by: 'u1' }), actorName: 'Pat Lee' },
        event(3, 'code_failed', 1, at(3), {}),
        {
          ...event(4, 'signer_corrected', 1, at(4), {
            by: 'u1',
            from: { name: 'Ann', email: 'a@x.com' },
            to: { name: 'Ann', email: 'b@y.com' },
            newLink: true,
          }),
          actorName: 'Pat Lee',
        },
        { ...event(5, 'cancelled', null, at(5), { cancelledBy: 'u1', reason: 'Wrong unit' }), actorName: 'Pat Lee' },
        event(6, 'signer_completed', 1, at(6), { identifiedBy: 'emailed_code' }),
        event(7, 'signer_completed', 1, at(7), { identifiedBy: 'code_waived' }),
        event(8, 'signer_completed', 1, at(8), { identifiedBy: 'link' }),
      ],
    );
    renderDetail();
    const timeline = (screen.getByText('Activity Timeline').closest('div') as HTMLElement).textContent ?? '';
    expect(timeline).toContain('Pat Lee let Ann through without a code');
    expect(timeline).toContain('\u201cPhone call\u201d');
    expect(timeline).toContain("Pat Lee got Ann's signing link");
    expect(timeline).not.toMatch(/copied/);
    expect(timeline).toContain('Wrong code entered for Ann');
    expect(timeline).toContain("Pat Lee changed Ann's email from a@x.com to b@y.com and gave them a new link");
    expect(timeline).toContain('Pat Lee canceled the request');
    expect(timeline).toContain('\u201cWrong unit\u201d');
    expect(timeline).toContain('Signed by Ann after entering an emailed code');
    expect(timeline).toContain('Signed by Ann without a code, let through by a manager');
    expect(timeline).toMatch(/Signed by Ann(?! after| without)/);
  });
});

describe('when the request cannot be read', () => {
  it('offers Try Again, which asks again', async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    mocks.state = { isLoading: false, error: new Error('Boom'), refetch };
    renderDetail();
    await user.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
