import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));
vi.mock('next/navigation', () => ({
  useParams: () => ({ submissionExternalId: 'sub-1', slug: 'abc' }),
}));
vi.unmock('@/components/pdf/pdf-viewer');
// jsdom has no canvas 2D context, which signature_pad needs at construction.
vi.mock('signature_pad', () => ({
  default: class {
    addEventListener() {}
    off() {}
    isEmpty() { return true; }
    toData() { return []; }
    fromData() {}
    clear() {}
  },
}));
// jsdom has no 2D canvas; the image encoder is the one part replaced.
vi.mock('@/lib/esign/signature-image', async (importActual) => ({
  ...(await importActual<typeof import('../../src/lib/esign/signature-image')>()),
  renderTypedSignature: (text: string) => `data:image/png;base64,TYPED-${text.length}`,
  canvasToSignaturePng: () => 'data:image/png;base64,DRAWN',
}));

import { __setPdfJsRuntimeImportForTests, type PdfJsModule } from '../../src/lib/pdfjs/browser';
import SigningPage from '../../src/app/sign/[submissionExternalId]/[slug]/page';
import { ESIGN_CONSENT_VERSION, ESIGN_DISCLOSURE } from '@propertypro/shared';

const field = (over: Record<string, unknown>) => ({
  signerRole: 'owner', page: 0, x: 10, y: 10, width: 30, height: 5, required: true, ...over,
});
const FIELDS = [
  field({ id: 'txt', type: 'text', label: 'Unit number', required: false, y: 10 }),
  field({ id: 'sig', type: 'signature', label: 'Owner Signature', y: 30 }),
  field({ id: 'sig2', type: 'signature', label: 'Second Signature', required: false, y: 50 }),
  field({ id: 'dt', type: 'date', label: 'Date signed', y: 70, x: 60 }),
  field({ id: 'chk', type: 'checkbox', label: 'I have read this', page: 1 }),
];

function context(over: Record<string, unknown> = {}) {
  return {
    signer: { id: 1, externalId: 's1', email: 'ana@example.com', name: 'Ana Ruiz', role: 'owner', status: 'pending' },
    submission: { externalId: 'sub-1', status: 'pending', effectiveStatus: 'pending', messageSubject: null, messageBody: 'Please sign by Friday.', expiresAt: null },
    template: { name: 'Template name', description: null },
    fields: FIELDS,
    isWaiting: false,
    waitingFor: null,
    pdfUrl: 'https://x/y.pdf',
    community: { name: 'Sunset Condos', timeZone: 'America/New_York' },
    sender: { name: 'Pat Manager', email: null, isRequester: true },
    documentName: 'Lease Addendum',
    copy: { state: 'none', until: null, emailed: false, willEmail: true },
    ...over,
  };
}

let getDocument: ReturnType<typeof vi.fn>;
let fetchMock: ReturnType<typeof vi.fn>;
let posted: Record<string, unknown>[];
let postedUrls: string[];

function stubPdfJs() {
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({ width: 612 * scale, height: 792 * scale }),
    render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
  };
  const doc = { numPages: 2, getPage: async () => page, destroy: vi.fn(async () => undefined) };
  getDocument = vi.fn(() => ({ promise: Promise.resolve(doc) }));
  __setPdfJsRuntimeImportForTests(
    vi.fn().mockResolvedValue({ GlobalWorkerOptions: { workerSrc: '' }, getDocument } as unknown as PdfJsModule),
  );
}

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
}

function renderPage(getResponses: Array<() => Promise<Response>> | Record<string, unknown> = context()) {
  const queue = Array.isArray(getResponses) ? [...getResponses] : null;
  fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      postedUrls.push(String(_url));
      posted.push(JSON.parse(String(init.body)));
      return (postHandler ?? (() => json({ data: { success: true, signerStatus: 'completed', submissionStatus: 'completed' } })))();
    }
    if (queue) return (queue.length > 1 ? queue.shift()! : queue[0]!)();
    return json({ data: getResponses });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SigningPage />
    </QueryClientProvider>,
  );
}
let postHandler: (() => Promise<Response>) | null;

async function ready() {
  return screen.findByRole('button', { name: /Owner Signature/ });
}

async function signFirst(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await ready());
  await user.click(await screen.findByRole('tab', { name: /Type/ }));
  await user.click(screen.getByRole('button', { name: 'Confirm' }));
}

describe('signing page', () => {
  beforeEach(() => {
    posted = [];
    postedUrls = [];
    postHandler = null;
    window.sessionStorage.clear();
    stubPdfJs();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    __setPdfJsRuntimeImportForTests(null);
  });

  it('keeps every typed character and loads the PDF once', async () => {
    const user = userEvent.setup();
    renderPage();
    const input = await screen.findByLabelText(/Unit number/);
    await user.type(input, 'Unit 204B');
    expect(screen.getByLabelText(/Unit number/)).toHaveValue('Unit 204B');
    expect(getDocument).toHaveBeenCalledTimes(1);
  });

  it('names the association and sender, sets the title, and has one h1 and one main', async () => {
    renderPage();
    await ready();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Pat Manager asked you to sign Lease Addendum');
    expect(screen.getByText('Sunset Condos')).toBeInTheDocument();
    expect(screen.queryByText(/Secured/)).not.toBeInTheDocument();
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(document.title).toBe('Sign Lease Addendum');
    expect(screen.getByText('Please sign by Friday.')).toBeVisible();
  });

  it('does not credit the sender with the request when a manager other than the requester answers', async () => {
    renderPage(context({ sender: { name: 'Dana Backup', email: 'dana@sunset.example', isRequester: false } }));
    await ready();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('You have been asked to sign Lease Addendum');
    expect(document.body.textContent).not.toMatch(/Dana Backup asked you/);
    expect(screen.getByText('Message from the sender')).toBeInTheDocument();
    expect(screen.queryByText('Message from Dana Backup')).toBeNull();
    // The contact line still names the person a reply reaches.
    expect(screen.getByRole('link', { name: 'dana@sunset.example' })).toBeInTheDocument();
  });

  it('names the requester in the message summary', async () => {
    renderPage();
    await ready();
    expect(screen.getByText('Message from Pat Manager')).toBeInTheDocument();
  });

  it('marks required and optional fields and counts only required ones', async () => {
    renderPage();
    await ready();
    expect(screen.getByRole('button', { name: 'Owner Signature, required' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Second Signature, optional' })).toBeInTheDocument();
    expect(screen.getByText('0 of 3 required fields done')).toBeInTheDocument();
  });

  it('keeps Finish an ordinary button and says which field is missing, then focuses it', async () => {
    const user = userEvent.setup();
    renderPage();
    await ready();
    const finish = screen.getByRole('button', { name: 'Finish' });
    expect(finish).not.toBeDisabled();
    expect(finish).not.toHaveAttribute('aria-disabled');
    expect(finish.className).not.toContain('aria-disabled');
    await user.click(finish);
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign the Owner Signature field');
    await waitFor(() => expect(screen.getByRole('button', { name: /Owner Signature/ })).toHaveFocus());
    expect(posted).toHaveLength(0);
  });

  it('sets the missing-field line in the same column as the footer, not at the window edge', async () => {
    const user = userEvent.setup();
    renderPage();
    await ready();
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    const alert = await screen.findByRole('alert');
    expect(alert.className).toContain('max-w-4xl');
    expect(alert.className).toContain('px-4');
  });

  it('disables Finish only while it is sending', async () => {
    const user = userEvent.setup();
    let release!: () => void;
    postHandler = () =>
      new Promise((resolve) => {
        release = () => resolve(new Response(JSON.stringify({ data: { success: true, submissionStatus: 'completed' } }), { status: 200, headers: { 'content-type': 'application/json' } }));
      });
    renderPage();
    await signFirst(user);
    await user.click(screen.getByRole('button', { name: /Date signed/ }));
    await user.click(screen.getByRole('button', { name: 'Next field' }));
    await user.click(await screen.findByRole('checkbox', { name: /I have read this/ }));
    await user.click(screen.getByLabelText(/I agree to sign it electronically/));
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    expect(await screen.findByRole('button', { name: 'Submitting...' })).toBeDisabled();
    release();
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('You signed'));
  });

  it('sends Finish to the consent box when only consent is missing', async () => {
    const user = userEvent.setup();
    renderPage();
    await signFirst(user);
    await user.click(screen.getByRole('button', { name: /Date signed/ }));
    await user.click(screen.getByRole('button', { name: 'Next field' }));
    await user.click(await screen.findByRole('checkbox', { name: /I have read this/ }));
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Tick the consent box');
    expect(document.getElementById('consent-checkbox')).toHaveFocus();
  });

  it('places the first signature at once on later signature fields', async () => {
    const user = userEvent.setup();
    renderPage();
    await signFirst(user);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Second Signature/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Second Signature, signed/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change signature' })).toBeInTheDocument();
  });

  it('stamps the date in the community time zone and clears it on a second tap', async () => {
    const user = userEvent.setup();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T02:30:00Z'));
    renderPage();
    await ready();
    const date = screen.getByRole('button', { name: /Date signed/ });
    await user.click(date);
    expect(screen.getByText('November 30, 2026')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Date signed/ }));
    expect(screen.queryByText('November 30, 2026')).not.toBeInTheDocument();
  });

  it('submits dates as YYYY-MM-DD and finishes with the signed message', async () => {
    const user = userEvent.setup();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T02:30:00Z'));
    renderPage();
    await signFirst(user);
    await user.click(screen.getByRole('button', { name: /Date signed/ }));
    await user.click(screen.getByRole('button', { name: 'Next field' }));
    await user.click(await screen.findByRole('checkbox', { name: /I have read this/ }));
    await user.click(screen.getByLabelText(/I agree to sign it electronically/));
    await user.click(screen.getByRole('button', { name: 'Finish' }));

    const heading = await screen.findByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent('You signed Lease Addendum');
    expect(heading).toHaveFocus();
    expect(screen.queryByText(/email/i)).not.toBeInTheDocument();
    const values = (posted[0]?.signedValues ?? {}) as Record<string, { value: string }>;
    expect(values.dt?.value).toBe('2026-11-30');
    expect(values.txt).toBeUndefined();
    expect(posted[0]?.consentVersion).toBe(ESIGN_CONSENT_VERSION);
    expect(window.sessionStorage.getItem('esign-signing:sub-1:abc')).toBeNull();
  });

  it('shows the disclosure about signing electronically before the first field', async () => {
    renderPage();
    const firstField = await screen.findByLabelText(/Unit number/);
    const summary = screen.getByText('About signing electronically');
    expect(summary.closest('details')).toHaveAttribute('open');
    for (const item of ESIGN_DISCLOSURE) expect(screen.getByText(item.body)).toBeVisible();
    // Before, in reading order: the disclosure precedes every field.
    expect(summary.compareDocumentPosition(firstField) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('lets the signer sign on paper instead: asks first, sends the note, and says what happens next', async () => {
    const user = userEvent.setup();
    postHandler = () => json({ data: { success: true } });
    renderPage();
    await ready();
    await user.click(screen.getByRole('button', { name: 'Sign on paper instead' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign on paper instead?' });
    expect(dialog).toHaveTextContent('This electronic request then ends for everyone on it');
    expect(posted).toHaveLength(0);
    await user.type(within(dialog).getByLabelText(/Note for the association/), 'Mail it to my unit');
    await user.click(within(dialog).getByRole('button', { name: 'Sign on paper' }));

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('You chose to sign Lease Addendum on paper');
    expect(posted).toEqual([{ action: 'paper', reason: 'Mail it to my unit' }]);
  });

  it('remembers on a later visit that this signer chose paper', async () => {
    renderPage(context({ signer: { ...context().signer, status: 'declined' }, onPaper: true, fields: [], pdfUrl: null }));
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('You chose to sign Lease Addendum on paper');
  });

  it('removes an emptied text value from what is sent', async () => {
    const user = userEvent.setup();
    renderPage();
    const input = await screen.findByLabelText(/Unit number/);
    await user.type(input, 'A');
    const read = () => JSON.parse(window.sessionStorage.getItem('esign-signing:sub-1:abc') ?? '{}');
    await waitFor(() => expect(read().values?.txt?.value).toBe('A'));
    await user.clear(screen.getByLabelText(/Unit number/));
    await waitFor(() => expect(read().values).toEqual({}));
  });

  it('reloads, keeping the answers, when the consent words changed since the page loaded', async () => {
    const user = userEvent.setup();
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    postHandler = () => json({ error: { code: 'ESIGN_CONSENT_STALE', message: 'The terms on this page were updated.' } }, 400);
    renderPage();
    await signFirst(user);
    await user.click(screen.getByRole('button', { name: /Date signed/ }));
    await user.click(screen.getByRole('button', { name: 'Next field' }));
    await user.click(await screen.findByRole('checkbox', { name: /I have read this/ }));
    await user.click(screen.getByLabelText(/I agree to sign it electronically/));
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    const stored = JSON.parse(window.sessionStorage.getItem('esign-signing:sub-1:abc') ?? '{}');
    expect(Object.keys(stored.values ?? {})).toEqual(expect.arrayContaining(['sig', 'dt', 'chk']));
  });

  it('shows the done state and refetches when the server says already signed', async () => {
    const user = userEvent.setup();
    postHandler = () => json({ error: { code: 'ESIGN_ALREADY_SIGNED', message: 'You have already signed.' } }, 422);
    const signedCtx = context({ signer: { ...context().signer, status: 'completed' }, fields: [], pdfUrl: null, copy: { state: 'available', until: '2026-12-31T03:30:00.000Z', emailed: false, willEmail: true } });
    renderPage([() => json({ data: context() }), () => json({ data: signedCtx })]);
    await signFirst(user);
    await user.click(screen.getByRole('button', { name: /Date signed/ }));
    await user.click(screen.getByRole('button', { name: 'Next field' }));
    await user.click(await screen.findByRole('checkbox', { name: /I have read this/ }));
    await user.click(screen.getByLabelText(/I agree to sign it electronically/));
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('You have already signed Lease Addendum');
    // The refetch is what brings the copy facts; without it no download is offered.
    await waitFor(() => expect(fetchMock.mock.calls.filter(([, i]) => i?.method !== 'POST')).toHaveLength(2));
    expect(await screen.findByRole('button', { name: 'Download Your Copy' })).toBeInTheDocument();
  });

  it('keeps answers and says so when the network fails', async () => {
    const user = userEvent.setup();
    postHandler = () => Promise.reject(new TypeError('Failed to fetch'));
    renderPage();
    await signFirst(user);
    await user.click(screen.getByRole('button', { name: /Date signed/ }));
    await user.click(screen.getByRole('button', { name: 'Next field' }));
    await user.click(await screen.findByRole('checkbox', { name: /I have read this/ }));
    await user.click(screen.getByLabelText(/I agree to sign it electronically/));
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'We could not reach the server. Your answers are still here. Try again.',
    );
    expect(screen.getByRole('button', { name: 'Finish' })).toBeInTheDocument();
  });

  it('restores answers after a reload and says so', async () => {
    window.sessionStorage.setItem(
      'esign-signing:sub-1:abc',
      JSON.stringify({ values: { txt: { fieldId: 'txt', type: 'text', value: 'Unit 9', signedAt: 'x' } } }),
    );
    renderPage();
    expect(await screen.findByLabelText(/Unit number/)).toHaveValue('Unit 9');
    expect(screen.getByText('We kept what you filled in.')).toBeInTheDocument();
  });

  it('warns before leaving with unsaved answers', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(await screen.findByLabelText(/Unit number/), 'x');
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('tells a signer who has not acted that a declined request cannot be signed', async () => {
    renderPage(context({ submission: { ...context().submission, effectiveStatus: 'declined', status: 'declined' }, fields: [], pdfUrl: null }));
    const h = await screen.findByRole('heading', { level: 1 });
    expect(h).toHaveTextContent('This request was declined, so it can no longer be signed');
    expect(screen.getAllByText(/Sunset Condos/).length).toBeGreaterThan(0);
  });

  it('tells a signed signer of a failed request the association is finishing', async () => {
    renderPage(
      context({
        signer: { ...context().signer, status: 'completed' },
        submission: { ...context().submission, effectiveStatus: 'processing_failed', status: 'processing_failed' },
        fields: [],
        pdfUrl: null,
      }),
    );
    expect(await screen.findByText('Your signature is saved. The association is finishing the document.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('You have already signed Lease Addendum');
  });

  it('draws focus back to the field after the dialog closes', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await ready());
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Owner Signature/ })).toHaveFocus());
  });

  it('gives a field a larger tap area where no neighbour is near, without changing its geometry', async () => {
    renderPage();
    const sig = await ready();
    expect(sig.className).toContain('min-h-6');
    expect(sig.className).toContain('before:-inset-3');
    expect(sig.style.top).toBe('30%');
    expect(sig.style.height).toBe('5%');
  });

  it('keeps the footer to the counter, Next field, Decline and Finish', async () => {
    renderPage();
    await ready();
    const footer = document.querySelector('footer')!;
    expect(within(footer).getAllByRole('button').map((b) => b.textContent)).toEqual(['Next field', 'Decline', 'Finish']);
    expect(within(footer).queryByText(/Florida Uniform/)).not.toBeInTheDocument();
  });

  it('draws an unfilled field label in the body text colour, which meets contrast on the tint', async () => {
    renderPage();
    const sig = await ready();
    const label = within(sig).getByText('Owner Signature *');
    expect(label.className).toContain('text-content');
    expect(label.className).not.toContain('text-interactive');
  });

  it('keeps a text input at least 24px tall inside a small field', async () => {
    renderPage(context({ fields: [field({ id: 'small', type: 'text', label: 'Unit number', height: 1, width: 10 })] }));
    expect((await screen.findByLabelText(/Unit number/)).className).toContain('min-h-6');
  });

  it('shows an unfilled checkbox as a box whose caption is clipped when it does not fit, and names it in title and label', async () => {
    const user = userEvent.setup();
    renderPage();
    await signFirst(user);
    await user.click(screen.getByRole('button', { name: /Date signed/ }));
    await user.click(screen.getByRole('button', { name: 'Next field' }));
    const box = await screen.findByRole('checkbox', { name: /I have read this/ });
    expect(box).toHaveAttribute('title', 'I have read this, required');
    const caption = within(box).getByText('I have read this *');
    expect(caption.className).toContain('whitespace-nowrap');
    expect(caption.className).not.toContain('truncate');
    expect(caption.parentElement!.className).toMatch(/flex-wrap/);
    expect(caption.parentElement!.className).toContain('overflow-hidden');
    expect(caption.parentElement).toHaveAttribute('aria-hidden', 'true');
  });

  it('gives default initials a short caption for a narrow box, chosen by the box width', async () => {
    renderPage(context({ fields: [field({ id: 'ini', type: 'initials', width: 12 })] }));
    const btn = await screen.findByRole('button', { name: /Initial here/ });
    const long = within(btn).getByText('Initial here *');
    const short = within(btn).getByText('Initials *');
    expect(btn.className).toContain('[container-type:inline-size]');
    expect(long.className).toMatch(/\bhidden\b/);
    expect(long.className).toContain('[@container(min-width:8rem)]:inline');
    expect(short.className).toContain('[@container(min-width:8rem)]:hidden');
    expect(short.className).not.toMatch(/(^|\s)hidden(\s|$)/);
  });

  it('gives initials with their own label no short form', async () => {
    renderPage(context({ fields: [field({ id: 'ini', type: 'initials', label: 'Initial each page' })] }));
    const btn = await screen.findByRole('button', { name: /Initial each page/ });
    expect(within(btn).queryByText(/^Initials/)).toBeNull();
  });

  it('puts the done message in the page once', async () => {
    const user = userEvent.setup();
    renderPage();
    await signFirst(user);
    await user.click(screen.getByRole('button', { name: /Date signed/ }));
    await user.click(screen.getByRole('button', { name: 'Next field' }));
    await user.click(await screen.findByRole('checkbox', { name: /I have read this/ }));
    await user.click(screen.getByLabelText(/I agree to sign it electronically/));
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    await screen.findByRole('heading', { level: 1 });
    expect(screen.getAllByText('You signed Lease Addendum')).toHaveLength(1);
  });

  it('does not refetch the request on focus or reconnect, so the PDF link stays put', async () => {
    renderPage();
    await ready();
    const gets = () => fetchMock.mock.calls.filter(([, init]) => init?.method !== 'POST').length;
    expect(gets()).toBe(1);
    // Come back to the tab, then lose and regain the connection.
    act(() => {
      window.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('offline'));
      window.dispatchEvent(new Event('online'));
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(gets()).toBe(1);
  });

  it('offers Try again when the request cannot be opened, and opens it when it works', async () => {
    const user = userEvent.setup();
    renderPage([() => Promise.reject(new TypeError('Failed to fetch')), () => json({ data: context() })]);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('We could not open this signing request');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await ready()).toBeInTheDocument();
  });

  it('keeps the page the signer is filling in when a later refresh fails', async () => {
    const user = userEvent.setup();
    postHandler = () => json({ error: { code: 'ESIGN_ALREADY_SIGNED', message: 'You have already signed.' } }, 422);
    renderPage([() => json({ data: context() }), () => Promise.reject(new TypeError('Failed to fetch'))]);
    await signFirst(user);
    await user.click(screen.getByRole('button', { name: /Date signed/ }));
    await user.click(screen.getByRole('button', { name: 'Next field' }));
    await user.click(await screen.findByRole('checkbox', { name: /I have read this/ }));
    await user.click(screen.getByLabelText(/I agree to sign it electronically/));
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    // Already signed is shown, and a failed refetch does not swap it for the error card.
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('You have already signed');
    expect(screen.queryByText('We could not open this signing request')).toBeNull();
  });

  it('quotes a cancel reason as a plain block, with no accent bar down its side', async () => {
    renderPage(
      context({
        submission: { externalId: 'sub-1', status: 'cancelled', effectiveStatus: 'cancelled', messageSubject: null, messageBody: null, expiresAt: null },
        cancelReason: 'Wrong unit listed',
      }),
    );
    const quote = (await screen.findByText('Wrong unit listed')).closest('blockquote')!;
    expect(quote.className).not.toMatch(/\bborder-l/);
  });

  it('does not say the sender is told when a signer declines', async () => {
    const user = userEvent.setup();
    renderPage();
    await ready();
    await user.click(screen.getByRole('button', { name: 'Decline' }));
    expect(screen.getByRole('dialog').textContent).not.toMatch(/will be told/);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Decline to sign' }));
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('You declined to sign Lease Addendum');
    const text = document.body.textContent ?? '';
    expect(text).toContain('Your decision is recorded.');
    expect(text).toContain('Contact Pat Manager at Sunset Condos');
    expect(text).not.toMatch(/has been told/);
  });

  it.each([
    ['declined', /another signer declined/],
    ['cancelled', /this request was canceled/],
    ['expired', /expired before it was finished/],
  ])('tells a signer who signed that the request was then %s', async (status, message) => {
    renderPage(
      context({
        signer: { ...context().signer, status: 'completed' },
        submission: { ...context().submission, effectiveStatus: status, status },
        fields: [],
        pdfUrl: null,
      }),
    );
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('You have already signed Lease Addendum');
    expect(document.body.textContent).toMatch(message);
    expect(document.body.textContent).toMatch(/will not be completed/);
    expect(document.body.textContent).toContain('Contact Pat Manager at Sunset Condos');
    expect(document.body.textContent).not.toContain('You can close this page.');
  });
});


// ---- The signer's own copy, who to write to, and what the page claims about email ----

const SIGNED = { status: 'completed' };
const signedContext = (over: Record<string, unknown> = {}) =>
  context({ signer: { ...context().signer, ...SIGNED }, fields: [], pdfUrl: null, ...over });
const COPY_AVAILABLE = {
  state: 'available',
  // 22:30 on Dec 30 in New York, already Dec 31 in UTC.
  until: '2026-12-31T03:30:00.000Z',
  emailed: false,
  willEmail: true,
};
const SENDER = { name: 'Pat Manager', email: 'pat@sunset.example', isRequester: true };

async function fillAndFinish(user: ReturnType<typeof userEvent.setup>) {
  await signFirst(user);
  await user.click(screen.getByRole('button', { name: /Date signed/ }));
  await user.click(screen.getByRole('button', { name: 'Next field' }));
  await user.click(await screen.findByRole('checkbox', { name: /I have read this/ }));
  await user.click(screen.getByLabelText(/I agree to sign it electronically/));
  await user.click(screen.getByRole('button', { name: 'Finish' }));
}

describe('signing page: finished state and the signer copy', () => {
  beforeEach(() => {
    posted = [];
    postedUrls = [];
    postHandler = null;
    window.sessionStorage.clear();
    stubPdfJs();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    __setPdfJsRuntimeImportForTests(null);
  });

  it('refetches after Finish and then offers the copy, the date in community time, and the email only when it was sent', async () => {
    const user = userEvent.setup();
    const after = signedContext({
      sender: SENDER,
      copy: { ...COPY_AVAILABLE, emailed: true },
      submission: { ...context().submission, effectiveStatus: 'completed', status: 'completed' },
    });
    renderPage([() => json({ data: context() }), () => json({ data: after })]);
    await fillAndFinish(user);
    expect(await screen.findByRole('button', { name: 'Download Your Copy' })).toBeInTheDocument();
    expect(screen.getByText('This link works until December 30, 2026 at 10:30 PM.')).toBeInTheDocument();
    expect(screen.getByText('We also emailed this link to ana@example.com.')).toBeInTheDocument();
    expect(screen.getByText('If it opens instead of saving, use Share, then Save to Files.')).toBeInTheDocument();
  });

  it.each(['processing', 'processing_failed'])('does not say the document is being finished beside a download button once the request is completed (kept answer %s)', async (kept) => {
    const user = userEvent.setup();
    postHandler = () => json({ data: { success: true, signerStatus: 'completed', submissionStatus: kept } });
    const after = signedContext({
      sender: SENDER,
      copy: COPY_AVAILABLE,
      submission: { ...context().submission, effectiveStatus: 'completed', status: 'completed' },
    });
    renderPage([() => json({ data: context() }), () => json({ data: after })]);
    await fillAndFinish(user);
    expect(await screen.findByRole('button', { name: 'Download Your Copy' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/being finished|finishing the document/);
  });

  it('still says the document is being finished while the request is processing', async () => {
    const user = userEvent.setup();
    postHandler = () => json({ data: { success: true, signerStatus: 'completed', submissionStatus: 'processing' } });
    renderPage([() => json({ data: context() }), () => json({ data: signedContext({ submission: { ...context().submission, effectiveStatus: 'processing', status: 'processing' } }) })]);
    await fillAndFinish(user);
    expect(await screen.findByText(/The signed document is being finished/)).toBeInTheDocument();
  });

  it('keeps the same status region from the success card to the arrival of the download, and keeps a failure out of it', async () => {
    const user = userEvent.setup();
    const after = signedContext({
      sender: SENDER,
      copy: COPY_AVAILABLE,
      submission: { ...context().submission, effectiveStatus: 'completed', status: 'completed' },
    });
    let release!: () => void;
    renderPage([
      () => json({ data: context() }),
      () => new Promise<Response>((resolve) => { release = () => resolve(new Response(JSON.stringify({ data: after }), { status: 200, headers: { 'content-type': 'application/json' } })); }),
    ]);
    await fillAndFinish(user);
    await screen.findByRole('heading', { level: 1, name: /You signed/ });
    const region = screen.getByRole('status');
    expect(region).toBeEmptyDOMElement();
    release();
    await screen.findByRole('button', { name: 'Download Your Copy' });
    expect(screen.getByRole('status')).toBe(region);
    expect(region).toContainElement(screen.getByRole('button', { name: 'Download Your Copy' }));
  });

  it('keeps the success card when the refresh after Finish fails', async () => {
    const user = userEvent.setup();
    renderPage([() => json({ data: context() }), () => Promise.reject(new TypeError('Failed to fetch'))]);
    await fillAndFinish(user);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('You signed Lease Addendum');
    await waitFor(() => expect(fetchMock.mock.calls.filter(([, i]) => i?.method !== 'POST')).toHaveLength(2));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('You signed Lease Addendum');
    expect(screen.queryByText('We could not open this signing request')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Download Your Copy' })).toBeNull();
  });

  it('says nothing about email when none was sent to this signer', async () => {
    renderPage(signedContext({ sender: SENDER, copy: { ...COPY_AVAILABLE, emailed: false } }));
    await screen.findByRole('button', { name: 'Download Your Copy' });
    expect(document.body.textContent).not.toMatch(/emailed/);
  });

  it('before everyone has signed, promises the link and an email only when the request sends email', async () => {
    const { unmount } = renderPage(
      signedContext({ copy: { state: 'pending', until: null, emailed: false, willEmail: true } }),
    );
    expect(await screen.findByText('When the signed document is ready, you can download your copy from this link.')).toBeInTheDocument();
    expect(screen.getByText('We will email you too.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download Your Copy' })).toBeNull();
    unmount();
    renderPage(signedContext({ copy: { state: 'pending', until: null, emailed: false, willEmail: false } }));
    await screen.findByText('When the signed document is ready, you can download your copy from this link.');
    expect(screen.queryByText('We will email you too.')).toBeNull();
  });

  it('after the copy window, says the link no longer downloads and who to ask', async () => {
    renderPage(
      signedContext({ sender: SENDER, copy: { state: 'expired', until: '2026-01-01T00:00:00Z', emailed: true, willEmail: true } }),
    );
    expect(await screen.findByText(/This link no longer downloads the document\./)).toBeInTheDocument();
    expect(document.body.textContent).toContain('Ask Pat Manager for a copy: pat@sunset.example.');
    expect(screen.queryByRole('button', { name: 'Download Your Copy' })).toBeNull();
  });

  it('shows no copy control to a signer who did not sign, whatever the server sent', async () => {
    renderPage(context({ isWaiting: true, waitingFor: 'Bo', copy: COPY_AVAILABLE }));
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: 'Download Your Copy' })).toBeNull();
    expect(document.body.textContent).not.toMatch(/download your copy/i);
  });

  it('shows no copy control to a signer whose copy state is none', async () => {
    renderPage(signedContext({ copy: { state: 'none', until: null, emailed: false, willEmail: true } }));
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: 'Download Your Copy' })).toBeNull();
    expect(document.body.textContent).not.toMatch(/When everyone has signed/);
  });

  describe('downloading', () => {
    let assign: ReturnType<typeof vi.fn>;
    let open: ReturnType<typeof vi.fn>;
    beforeEach(() => {
      assign = vi.fn();
      open = vi.fn();
      vi.stubGlobal('location', { ...window.location, assign });
      vi.stubGlobal('open', open);
    });

    it('asks for a link, then navigates this window (no popup after an await)', async () => {
      const user = userEvent.setup();
      postHandler = () => json({ data: { downloadUrl: 'https://files.example/signed.pdf' } });
      renderPage(signedContext({ copy: COPY_AVAILABLE }));
      await user.click(await screen.findByRole('button', { name: 'Download Your Copy' }));
      await waitFor(() => expect(assign).toHaveBeenCalledWith('https://files.example/signed.pdf'));
      expect(open).not.toHaveBeenCalled();
      expect(postedUrls).toEqual(['/api/v1/esign/sign/sub-1/abc/download']);
    });

    it('says so in an alert when it fails, keeps the button, and keeps focus on it', async () => {
      const user = userEvent.setup();
      postHandler = () => json({ error: { code: 'X', message: 'The copy is not ready yet.' } }, 422);
      renderPage(signedContext({ copy: COPY_AVAILABLE }));
      const button = await screen.findByRole('button', { name: 'Download Your Copy' });
      await user.click(button);
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('The copy is not ready yet.');
      // An alert inside the polite region would be announced twice.
      expect(alert.closest('[role="status"]')).toBeNull();
      expect(assign).not.toHaveBeenCalled();
      const again = screen.getByRole('button', { name: 'Download Your Copy' });
      expect(again).toBe(button);
      expect(document.activeElement).toBe(button);
    });

    it('does not drop focus while the link is being prepared', async () => {
      const user = userEvent.setup();
      let release!: () => void;
      postHandler = () =>
        new Promise((resolve) => {
          release = () => resolve(new Response(JSON.stringify({ data: { downloadUrl: 'https://f/x.pdf' } }), { status: 200, headers: { 'content-type': 'application/json' } }));
        });
      renderPage(signedContext({ copy: COPY_AVAILABLE }));
      const button = await screen.findByRole('button', { name: 'Download Your Copy' });
      await user.click(button);
      expect(document.activeElement).toBe(button);
      expect(button).not.toBeDisabled();
      expect(button).toHaveAttribute('aria-disabled', 'true');
      release();
      await waitFor(() => expect(assign).toHaveBeenCalled());
    });

    it('is at least 44px tall below md, with the md twin', async () => {
      renderPage(signedContext({ copy: COPY_AVAILABLE }));
      const button = await screen.findByRole('button', { name: 'Download Your Copy' });
      expect(button.className).toMatch(/(^|\s)h-11(\s|$)/);
      expect(button.className).toMatch(/md:h-10(\s|$)/);
    });
  });
});

describe('signing page: contacting the sender', () => {
  beforeEach(() => {
    posted = [];
    postedUrls = [];
    postHandler = null;
    window.sessionStorage.clear();
    stubPdfJs();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    __setPdfJsRuntimeImportForTests(null);
  });

  const submission = (status: string) => ({
    ...context().submission,
    effectiveStatus: status,
    status,
  });
  const DEAD: Array<[string, Record<string, unknown>]> = [
    ['declined', { submission: submission('declined'), fields: [], pdfUrl: null }],
    ['canceled', { submission: submission('cancelled'), fields: [], pdfUrl: null }],
    ['expired', { submission: submission('expired'), fields: [], pdfUrl: null }],
    ['waiting', { isWaiting: true, waitingFor: 'Bo Chen', fields: [], pdfUrl: null }],
    ['unavailable', { fields: [], pdfUrl: null }],
    ['declined by you', { signer: { ...context().signer, status: 'declined' }, fields: [], pdfUrl: null }],
    ['ended after you signed', { signer: { ...context().signer, status: 'completed' }, submission: submission('cancelled'), fields: [], pdfUrl: null }],
  ];

  it.each(DEAD)('links the sender address when the page is %s', async (_name, over) => {
    renderPage(context({ ...over, sender: SENDER }));
    await screen.findByRole('heading', { level: 1 });
    const link = screen.getByRole('link', { name: 'pat@sunset.example' });
    expect(link).toHaveAttribute('href', 'mailto:pat@sunset.example?subject=Question%20about%20Lease%20Addendum');
  });

  it.each(DEAD)('falls back to the plain words, with no link, when the page is %s and there is no address', async (_name, over) => {
    renderPage(context({ ...over, sender: { name: 'Pat Manager', email: null, isRequester: true } }));
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('link')).toBeNull();
    expect(document.body.textContent).toContain('Contact Pat Manager at Sunset Condos if you have questions.');
  });

  it('puts the address once on the active page', async () => {
    renderPage(context({ sender: SENDER }));
    await ready();
    expect(screen.getAllByRole('link', { name: 'pat@sunset.example' })).toHaveLength(1);
  });

  it('never links an address that is not a plain one', async () => {
    renderPage(context({ sender: { name: 'Pat', email: 'x@y.com?bcc=evil@z.com', isRequester: true } }));
    await ready();
    // The field list's in-page links are fine; the address must not become one.
    const list = screen.getByRole('list', { name: 'Fields to complete' });
    for (const link of screen.queryAllByRole('link')) expect(list).toContainElement(link);
    expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
  });

  it('tells the signer, before declining, that the reason goes to the sender, and does not claim an email afterward', async () => {
    const user = userEvent.setup();
    renderPage();
    await ready();
    await user.click(screen.getByRole('button', { name: 'Decline' }));
    expect(screen.getByRole('dialog').textContent).toMatch(/Any reason you give is shared with the sender and the association's managers\./);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Decline to sign' }));
    await screen.findByText('You declined to sign Lease Addendum');
    expect(document.body.textContent).not.toMatch(/emailed|told|notified/i);
  });
});

describe('signing page: phone and access (E-Sign study slice 8)', () => {
  beforeEach(() => {
    posted = [];
    postedUrls = [];
    postHandler = null;
    window.sessionStorage.clear();
    stubPdfJs();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    __setPdfJsRuntimeImportForTests(null);
  });

  // C33: at 400% zoom (320x256) the pinned footer covered 43% of the window, and on a
  // phone on its side 22%. On a short window it now sits in flow after the document and margin.
  it('pins the footer only where the window has height to spare', async () => {
    renderPage();
    await ready();
    const footer = document.querySelector('footer')!;
    expect(footer).toHaveClass('sticky', 'bottom-0', 'short:relative');
  });

  // C34: the page arrows were 28px squares on a phone.
  it('gives the page arrows a 44px tap target below md, with the md twin', async () => {
    renderPage();
    await ready();
    for (const name of ['Previous page', 'Next page']) {
      expect(await screen.findByRole('button', { name })).toHaveClass('min-h-11', 'min-w-11', 'md:min-h-0', 'md:min-w-0');
    }
  });

  // C38: "Change signature" was coral-600 on the page sand, 4.28:1.
  it('draws Change signature and Change initials in the link colour, which meets contrast on the page', async () => {
    const user = userEvent.setup();
    renderPage(context({ fields: [...FIELDS, field({ id: 'ini', type: 'initials', label: '', y: 85 })] }));
    await signFirst(user);
    await user.click(screen.getByRole('button', { name: /^Initial here/ }));
    for (const name of ['Change signature', 'Change initials']) {
      const button = screen.getByRole('button', { name });
      expect(button).toHaveClass('text-content-link');
      expect(button).not.toHaveClass('text-interactive');
    }
  });

  // C38 / C20: the tab said "Sign Lease Addendum" after signing, and "PropertyPro Florida" on a dead link.
  it('names each state in the tab title', async () => {
    const user = userEvent.setup();
    renderPage();
    await ready();
    expect(document.title).toBe('Sign Lease Addendum');
    await fillAndFinish(user);
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('You signed Lease Addendum'));
    expect(document.title).toBe('You signed Lease Addendum');
  });

  it('names an expired request in the tab title', async () => {
    renderPage(context({ submission: { ...context().submission, status: 'expired', effectiveStatus: 'expired' } }));
    await screen.findByRole('heading', { level: 1, name: 'This request has expired' });
    expect(document.title).toBe('This request has expired');
  });

  it('gives the route a title of its own before the page has drawn', async () => {
    const layout = await import('../../src/app/sign/layout');
    expect(layout.metadata.title).toBe('Signing request');
  });

  // C45: the initials were a second dialog with another blank field.
  it('adopts initials with a typed signature, so each initials box then takes one tap', async () => {
    const user = userEvent.setup();
    const withInitials = [...FIELDS, field({ id: 'ini', type: 'initials', label: '', y: 85 })];
    renderPage(context({ fields: withInitials }));
    await user.click(await ready());
    expect(screen.getByRole('tab', { name: /Type/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('Your full name')).toHaveValue('Ana Ruiz');
    expect(await screen.findByAltText(/^Preview of your initials/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /^Initial here/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Initial here, signed/ })).toBeInTheDocument();
  });

  it('does not offer initials when the document asks for none', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await ready());
    expect(await screen.findByAltText(/Preview of your typed signature/)).toBeInTheDocument();
    expect(screen.queryByAltText(/^Preview of your initials/)).not.toBeInTheDocument();
  });
  // R20: on a phone the form is drawn at about 0.48 scale, so its printed words are unreadable.
  describe('prompt strip', () => {
    const SENTENCE = 'I have received and read the community rules, and I agree to follow them.';
    const ONE_PAGE = [
      field({ id: 'txt', type: 'text', label: 'Unit number', required: false, y: 10 }),
      field({ id: 'sig', type: 'signature', label: 'Owner Signature', y: 30 }),
      field({ id: 'chk', type: 'checkbox', label: SENTENCE, y: 50, width: 3, height: 2 }),
    ];
    const strip = () => screen.queryByTestId('field-prompt');

    it('is not drawn before a field is active', async () => {
      renderPage(context({ fields: ONE_PAGE }));
      await ready();
      expect(strip()).not.toBeInTheDocument();
    });

    it("shows a text box's label while it is filled in, and keeps it after typing", async () => {
      const user = userEvent.setup();
      renderPage(context({ fields: ONE_PAGE }));
      await user.click(await screen.findByLabelText(/Unit number/));
      expect(strip()).toHaveTextContent('Unit number');
      await user.type(screen.getByLabelText(/Unit number/), '204B');
      expect(strip()).toHaveTextContent('Unit number');
      expect(screen.getByLabelText(/Unit number/)).toHaveValue('204B');
    });

    it('states the whole sentence a resident ticks', async () => {
      renderPage(context({ fields: ONE_PAGE }));
      await ready();
      const box = screen.getByRole('checkbox', { name: new RegExp(SENTENCE.slice(0, 20)) });
      // A tap with no focus, as iOS Safari delivers it: the tap alone must name the field.
      fireEvent.click(box);
      expect(document.activeElement).not.toBe(box);
      expect(strip()).toHaveTextContent(SENTENCE);
      expect(strip()).toHaveTextContent('Ticked');
      // The box itself behaves as before: one tap ticks it.
      expect(screen.getByRole('checkbox', { name: new RegExp(SENTENCE.slice(0, 20)) })).toHaveAttribute(
        'aria-checked',
        'true',
      );
    });

    it('says "Sign here" for the signature box once it is signed and focus is back on it', async () => {
      const user = userEvent.setup();
      renderPage(context({ fields: ONE_PAGE }));
      await signFirst(user);
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      await waitFor(() => expect(strip()).toHaveTextContent('Sign here'));
      expect(strip()).toHaveTextContent('Owner Signature');
      expect(strip()).toHaveTextContent('Signed');
    });

    it('goes away when the signer moves on to the consent box', async () => {
      const user = userEvent.setup();
      renderPage(context({ fields: ONE_PAGE }));
      await user.click(await screen.findByLabelText(/Unit number/));
      expect(strip()).toBeInTheDocument();
      await user.click(screen.getByRole('checkbox', { name: /About signing electronically/ }));
      await waitFor(() => expect(strip()).not.toBeInTheDocument());
    });

    // A mouse focuses on press. Had the strip gone then, the pinned footer would
    // shrink under a page scrolled to the bottom, and the release would land on
    // something else: the click on the consent box was lost (e2e, after #1620).
    it('waits for the click to finish before it goes, so the footer does not move under the pointer', async () => {
      const user = userEvent.setup();
      renderPage(context({ fields: ONE_PAGE }));
      await user.click(await screen.findByLabelText(/Unit number/));
      const consent = screen.getByRole('checkbox', { name: /About signing electronically/ });
      await user.pointer({ keys: '[MouseLeft>]', target: consent });
      expect(document.activeElement).toBe(consent);
      expect(strip()).toBeInTheDocument();
      await user.pointer({ keys: '[/MouseLeft]', target: consent });
      expect(consent).toBeChecked();
      await waitFor(() => expect(strip()).not.toBeInTheDocument());
    });

    it('goes at once when focus moves by keyboard', async () => {
      const user = userEvent.setup();
      renderPage(context({ fields: ONE_PAGE }));
      await user.click(await screen.findByLabelText(/Unit number/));
      expect(strip()).toBeInTheDocument();
      act(() => screen.getByRole('checkbox', { name: /About signing electronically/ }).focus());
      expect(strip()).not.toBeInTheDocument();
    });

    it('follows Next field to the field it moves to', async () => {
      const user = userEvent.setup();
      renderPage(context({ fields: ONE_PAGE }));
      await ready();
      await user.click(screen.getByRole('button', { name: 'Next field' }));
      await waitFor(() => expect(strip()).toHaveTextContent('Sign here'));
    });
  });
});

describe('signing page margin', () => {
  beforeEach(() => {
    posted = [];
    postedUrls = [];
    postHandler = null;
    window.sessionStorage.clear();
    stubPdfJs();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    __setPdfJsRuntimeImportForTests(null);
  });

  const follows = (a: Element, b: Element) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it('keeps the margin in order: who asked, progress, the field list, consent, then the actions', async () => {
    renderPage();
    await ready();
    const who = screen.getByRole('region', { name: 'Who asked' });
    const progress = screen.getByRole('status');
    const list = screen.getByRole('list', { name: 'Fields to complete' });
    const consent = screen.getByRole('region', { name: 'Consent' });
    const finish = screen.getByRole('button', { name: 'Finish' });
    const decline = screen.getByRole('button', { name: 'Decline' });
    expect(who).toHaveTextContent('Pat Manager, Sunset Condos');
    expect(who).toHaveTextContent('Please sign by Friday.');
    expect(follows(who, list)).toBe(true);
    const disclosure = screen.getByText('About signing electronically').closest('details')!;
    expect(follows(list, disclosure)).toBe(true);
    expect(follows(disclosure, consent)).toBe(true);
    // The counter lives with the actions in the one footer block.
    expect(progress.closest('footer')).toBe(decline.closest('footer'));
    expect(who).toHaveClass('order-1');
    expect(list.closest('[class*="order-3"]')).not.toBeNull();
    expect(follows(consent, decline)).toBe(true);
    expect(follows(decline, finish)).toBe(true);
  });

  it('lists one row per field, each a link with its word, and flips a row to Done once filled', async () => {
    const user = userEvent.setup();
    renderPage();
    await ready();
    const list = screen.getByRole('list', { name: 'Fields to complete' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(FIELDS.length);
    for (const row of rows) {
      expect(within(row).getByRole('link')).toBeInTheDocument();
      expect(within(row).getByText(/^(To do|Optional)$/)).toBeInTheDocument();
    }
    expect(within(list).getByText('Second Signature (optional)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Date signed/ }));
    expect(within(list).getAllByText('Optional')).toHaveLength(2);
    const dateRow = within(list).getByRole('link', { name: /Date signed/ });
    expect(within(dateRow).getByText('Done')).toBeInTheDocument();
    expect(within(list).getAllByText('Done')).toHaveLength(1);
  });

  it('moves focus to a field when its row is chosen, including one on page 2', async () => {
    const user = userEvent.setup();
    renderPage();
    await ready();
    const list = screen.getByRole('list', { name: 'Fields to complete' });
    await user.click(within(list).getByRole('link', { name: /Owner Signature/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Owner Signature/ })).toHaveFocus());
    await user.click(within(list).getByRole('link', { name: /I have read this/ }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /I have read this/ })).toHaveFocus());
  });

  it('has exactly one Finish, one consent box and one progress counter', async () => {
    renderPage();
    await ready();
    expect(document.querySelectorAll('#finish-signing')).toHaveLength(1);
    expect(document.querySelectorAll('#consent-checkbox')).toHaveLength(1);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getAllByText('0 of 3 required fields done')).toHaveLength(1);
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  it('draws the PDF as a framed page, not a card, and the consent and disclosure without boxes', async () => {
    renderPage();
    await ready();
    const frame = document.querySelector('[data-testid="signing-page-frame"]')!;
    expect(frame).not.toBeNull();
    expect(frame.className).not.toMatch(/shadow|rounded-md|\bp-4\b/);
    const consent = screen.getByRole('region', { name: 'Consent' });
    expect(consent.querySelector('label')!.className).not.toMatch(/rounded|shadow|bg-surface-card/);
    const disclosure = screen.getByText('About signing electronically').closest('details')!;
    expect(disclosure.className).not.toMatch(/rounded|shadow|bg-surface-card|\bp-4\b/);
    expect(disclosure.querySelector('dl')!.parentElement!.className).not.toMatch(/rounded|border|bg-surface-card|\bp-4\b/);
    expect(screen.getByText('Please sign by Friday.').className).not.toMatch(/rounded|bg-surface-hover/);
  });

  it('starts a short sender message open and a long one closed, with the summary showing', async () => {
    renderPage();
    await ready();
    expect(screen.getByText('Message from Pat Manager').closest('details')).toHaveAttribute('open');
  });

  it('starts a sender message over 300 characters closed', async () => {
    const long = 'x'.repeat(301);
    renderPage(context({ submission: { ...context().submission, messageBody: long } }));
    await ready();
    const details = screen.getByText('Message from Pat Manager').closest('details')!;
    expect(details).not.toHaveAttribute('open');
    expect(screen.getByText('Message from Pat Manager')).toBeVisible();
  });
});
