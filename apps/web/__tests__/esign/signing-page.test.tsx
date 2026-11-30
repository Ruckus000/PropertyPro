import { act, render, screen, waitFor, within } from '@testing-library/react';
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
    sender: { name: 'Pat Manager' },
    documentName: 'Lease Addendum',
    ...over,
  };
}

let getDocument: ReturnType<typeof vi.fn>;
let fetchMock: ReturnType<typeof vi.fn>;
let posted: Record<string, unknown>[];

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
    await user.click(screen.getByLabelText(/I agree to sign this document electronically/));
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
    expect(screen.getByText('Nov 30, 2026')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Date signed/ }));
    expect(screen.queryByText('Nov 30, 2026')).not.toBeInTheDocument();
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
    await user.click(screen.getByLabelText(/I agree to sign this document electronically/));
    await user.click(screen.getByRole('button', { name: 'Finish' }));

    const heading = await screen.findByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent('You signed Lease Addendum');
    expect(heading).toHaveFocus();
    expect(screen.queryByText(/email/i)).not.toBeInTheDocument();
    const values = (posted[0]?.signedValues ?? {}) as Record<string, { value: string }>;
    expect(values.dt?.value).toBe('2026-11-30');
    expect(values.txt).toBeUndefined();
    expect(window.sessionStorage.getItem('esign-signing:sub-1:abc')).toBeNull();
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

  it('shows the done state and refetches when the server says already signed', async () => {
    const user = userEvent.setup();
    postHandler = () => json({ error: { code: 'ESIGN_ALREADY_SIGNED', message: 'You have already signed.' } }, 422);
    const signedCtx = context({ signer: { ...context().signer, status: 'completed' }, fields: [], pdfUrl: null });
    renderPage([() => json({ data: context() }), () => json({ data: signedCtx })]);
    await signFirst(user);
    await user.click(screen.getByRole('button', { name: /Date signed/ }));
    await user.click(screen.getByRole('button', { name: 'Next field' }));
    await user.click(await screen.findByRole('checkbox', { name: /I have read this/ }));
    await user.click(screen.getByLabelText(/I agree to sign this document electronically/));
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('You have already signed Lease Addendum');
  });

  it('keeps answers and says so when the network fails', async () => {
    const user = userEvent.setup();
    postHandler = () => Promise.reject(new TypeError('Failed to fetch'));
    renderPage();
    await signFirst(user);
    await user.click(screen.getByRole('button', { name: /Date signed/ }));
    await user.click(screen.getByRole('button', { name: 'Next field' }));
    await user.click(await screen.findByRole('checkbox', { name: /I have read this/ }));
    await user.click(screen.getByLabelText(/I agree to sign this document electronically/));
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
    const footer = screen.getByRole('contentinfo');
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
    await user.click(screen.getByLabelText(/I agree to sign this document electronically/));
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
    await user.click(screen.getByLabelText(/I agree to sign this document electronically/));
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    // Already signed is shown, and a failed refetch does not swap it for the error card.
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('You have already signed');
    expect(screen.queryByText('We could not open this signing request')).toBeNull();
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
    ['cancelled', /sender canceled this request/],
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
