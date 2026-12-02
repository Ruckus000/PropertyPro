import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { axe } from 'vitest-axe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));
vi.mock('next/navigation', () => ({
  useParams: () => ({ submissionExternalId: 'sub-1', slug: 'abc' }),
}));
vi.unmock('@/components/pdf/pdf-viewer');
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

import { __setPdfJsRuntimeImportForTests, type PdfJsModule } from '../../src/lib/pdfjs/browser';
import SigningPage from '../../src/app/sign/[submissionExternalId]/[slug]/page';

const FIELDS = [
  { id: 'txt', type: 'text', label: 'Unit number', signerRole: 'owner', page: 0, x: 10, y: 10, width: 30, height: 5, required: true },
];

function open(over: Record<string, unknown> = {}) {
  return {
    signer: { id: 1, externalId: 's1', email: 'ana@example.com', name: 'Ana Ruiz', role: 'owner', status: 'pending' },
    submission: { externalId: 'sub-1', status: 'pending', effectiveStatus: 'pending', messageSubject: null, messageBody: null, expiresAt: null },
    template: { name: 'Template name', description: null },
    fields: FIELDS,
    isWaiting: false,
    waitingFor: null,
    pdfUrl: 'https://x/y.pdf',
    community: { name: 'Sunset Condos', timeZone: 'America/New_York' },
    sender: { name: 'Pat Manager', email: 'pat@sunset.example', isRequester: true },
    documentName: 'Lease Addendum',
    copy: { state: 'none', until: null, emailed: false, willEmail: true },
    access: { required: false, sentTo: null, codeOut: false, resendIn: 0, lockedOut: false },
    cancelReason: null,
    ...over,
  };
}

/** What the server sends while a code is needed: nothing that names the document or the person. */
function locked(access: Record<string, unknown> = {}, over: Record<string, unknown> = {}) {
  return open({
    signer: { id: 1, externalId: 's1', email: 'a***@e***.com', name: null, role: 'owner', status: 'pending' },
    fields: [],
    pdfUrl: null,
    documentName: 'this document',
    template: { name: 'this document', description: null },
    access: { required: true, sentTo: 'a***@e***.com', codeOut: false, resendIn: 0, lockedOut: false, ...access },
    ...over,
  });
}

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
}
const fail = (code: string, message: string, status = 422) => json({ error: { code, message } }, status);

let fetchMock: ReturnType<typeof vi.fn>;
let calls: Array<{ url: string; method: string; body: Record<string, unknown> | null }>;
let postHandler: (url: string, body: Record<string, unknown>) => Promise<Response>;

function renderPage(gets: Array<Record<string, unknown>>) {
  const queue = [...gets];
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ url: String(url), method, body });
    if (method === 'POST') return postHandler(String(url), body ?? {});
    const next = queue.length > 1 ? queue.shift()! : queue[0]!;
    return json({ data: next });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SigningPage />
    </QueryClientProvider>,
  );
}

const posts = () => calls.filter((c) => c.method === 'POST');

function stubPdfJs() {
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({ width: 612 * scale, height: 792 * scale }),
    render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
  };
  const doc = { numPages: 1, getPage: async () => page, destroy: vi.fn(async () => undefined) };
  __setPdfJsRuntimeImportForTests(
    vi.fn().mockResolvedValue({
      GlobalWorkerOptions: { workerSrc: '' },
      getDocument: vi.fn(() => ({ promise: Promise.resolve(doc) })),
    } as unknown as PdfJsModule),
  );
}

beforeEach(() => {
  calls = [];
  postHandler = () => json({ data: { sentTo: 'a***@e***.com' } });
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

async function askForCode(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Email Me a Code' }));
  return screen.findByLabelText('6-digit code');
}

describe('code screen', () => {
  it('sends nothing by opening the page, and names neither the document nor the person', async () => {
    renderPage([locked()]);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent("Confirm it's you");
    expect(posts()).toHaveLength(0);
    expect(screen.getByText(/Sunset Condos asks for a code before you can open this document/)).toBeInTheDocument();
    expect(screen.getByText(/We email it to a\*\*\*@e\*\*\*\.com/)).toBeInTheDocument();
    expect(screen.queryByLabelText('6-digit code')).toBeNull();
    const text = document.body.textContent ?? '';
    for (const secret of ['Lease Addendum', 'Ana', 'ana@example.com', 'Unit number']) expect(text).not.toContain(secret);
    expect(document.title).toBe("Confirm it's you");
    // The sender contact line still shows, so a locked signer can reach someone.
    expect(screen.getByRole('link', { name: 'pat@sunset.example' })).toBeInTheDocument();
  });

  it('emails a code only when asked, then shows the form with its words', async () => {
    const user = userEvent.setup();
    renderPage([locked()]);
    const input = await askForCode(user);
    expect(posts().map((p) => p.body)).toEqual([{ action: 'send' }]);
    expect(input).toHaveAttribute('inputmode', 'numeric');
    expect(input).toHaveAttribute('autocomplete', 'one-time-code');
    expect(input).toHaveAttribute('type', 'text');
    expect(Number(input.getAttribute('maxlength'))).toBeGreaterThan(6);
    expect(input.className).toContain('text-base');
    expect(
      screen.getByText(
        'We sent a code to a***@e***.com. It works for 10 minutes. Check your spam folder if it is not there.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Send a New Code/ })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
    await waitFor(() => expect(input).toHaveFocus());
  });

  it('shows the form straight away when a code is already out', async () => {
    renderPage([locked({ codeOut: true, resendIn: 0 })]);
    expect(await screen.findByLabelText('6-digit code')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Email Me a Code' })).toBeNull();
    expect(posts()).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Send a New Code' })).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('counts down to the next code without changing the button name', async () => {
    renderPage([locked({ codeOut: true, resendIn: 3 })]);
    const button = await screen.findByRole('button', { name: /Send a New Code/ });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveTextContent('(3s)');
    await waitFor(() => expect(button).toHaveTextContent('(2s)'), { timeout: 2500 });
    await waitFor(() => expect(button).not.toHaveAttribute('aria-disabled', 'true'), { timeout: 4500 });
    expect(button).toHaveAccessibleName('Send a New Code');
  }, 10000);

  it('does not send a second code while the countdown runs', async () => {
    const user = userEvent.setup();
    renderPage([locked({ codeOut: true, resendIn: 30 })]);
    await user.click(await screen.findByRole('button', { name: /Send a New Code/ }));
    expect(posts()).toHaveLength(0);
  });

  it('says a wrong code is wrong, keeps focus in the box and selects what was typed', async () => {
    const user = userEvent.setup();
    postHandler = (_url, body) =>
      body.action === 'enter'
        ? fail('ESIGN_CODE_WRONG', 'That code is not right. Check the email and try again.')
        : json({ data: { sentTo: 'a***@e***.com' } });
    renderPage([locked({ codeOut: true })]);
    const input = await screen.findByLabelText('6-digit code');
    await user.type(input, '123456');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That code is not right');
    expect(input).toHaveFocus();
    expect((input as HTMLInputElement).selectionStart).toBe(0);
    expect((input as HTMLInputElement).selectionEnd).toBe(6);
    expect(posts()[0]?.body).toEqual({ action: 'enter', code: '123456' });
  });

  it('submits on Enter and never submits by itself', async () => {
    const user = userEvent.setup();
    postHandler = () => fail('ESIGN_CODE_WRONG', 'That code is not right.');
    renderPage([locked({ codeOut: true })]);
    const input = await screen.findByLabelText('6-digit code');
    await user.type(input, '123456');
    expect(posts()).toHaveLength(0);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(posts()).toHaveLength(1));
  });

  it('clears a code that has died and moves focus to the button that sends a new one', async () => {
    const user = userEvent.setup();
    postHandler = () => fail('ESIGN_CODE_DEAD', 'That code no longer works. Ask for a new one.');
    renderPage([locked({ codeOut: true })]);
    const input = await screen.findByLabelText('6-digit code');
    await user.type(input, '123456');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('no longer works');
    expect(input).toHaveValue('');
    expect(screen.getByRole('button', { name: /Send a New Code/ })).toHaveFocus();
  });

  it('keeps focus in the box when a code dies while the wait for another is still on', async () => {
    const user = userEvent.setup();
    postHandler = () => fail('ESIGN_CODE_DEAD', 'That code no longer works. Ask for a new one.');
    renderPage([locked({ codeOut: true, resendIn: 40 })]);
    const input = await screen.findByLabelText('6-digit code');
    await user.type(input, '123456');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('alert');
    expect(input).toHaveFocus();
    // Why the button does nothing yet, for someone who cannot see the countdown.
    expect(screen.getByRole('button', { name: /Send a New Code/ })).toHaveAccessibleDescription(
      'You can ask for another code within a minute.',
    );
  });

  it('shows no form once the signer is locked out, and says who to contact', async () => {
    renderPage([locked({ lockedOut: true })]);
    expect(await screen.findByText(/Too many tries/)).toHaveTextContent('Ask Pat Manager to send you a new code, then reload this page.');
    expect(screen.queryByLabelText('6-digit code')).toBeNull();
    expect(screen.queryByRole('button', { name: /Code/ })).toBeNull();
    expect(screen.getByText(/Contact Pat Manager at Sunset Condos/)).toBeInTheDocument();
  });

  it('locks the screen when a send is refused for too many tries', async () => {
    const user = userEvent.setup();
    postHandler = () => fail('ESIGN_CODE_LOCKED', 'Too many tries.');
    renderPage([locked()]);
    await user.click(await screen.findByRole('button', { name: 'Email Me a Code' }));
    expect(await screen.findByText(/Too many tries, so this link is locked/)).toBeInTheDocument();
  });

  it('keeps the button when a send fails and says what to do', async () => {
    const user = userEvent.setup();
    postHandler = () => Promise.reject(new TypeError('Failed to fetch'));
    renderPage([locked()]);
    await user.click(await screen.findByRole('button', { name: 'Email Me a Code' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('We could not send a code');
    expect(screen.getByRole('button', { name: 'Email Me a Code' })).toBeInTheDocument();
  });

  it('refetches after a good code and moves focus to the page heading', async () => {
    const user = userEvent.setup();
    postHandler = () => json({ data: { sentTo: null } });
    renderPage([locked({ codeOut: true }), open()]);
    await user.type(await screen.findByLabelText('6-digit code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const heading = await screen.findByRole('heading', { level: 1, name: /Lease Addendum/ });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(document.title).toBe('Sign Lease Addendum');
    expect(calls.filter((c) => c.method === 'GET')).toHaveLength(2);
  });

  it('opens the signed copy after a code, offering it in words', async () => {
    const user = userEvent.setup();
    const signed = { signer: { id: 1, externalId: 's1', email: 'a***@e***.com', name: null, role: 'owner', status: 'completed' } };
    postHandler = () => json({ data: { sentTo: null } });
    const after = open({
      signer: { ...open().signer, status: 'completed' },
      fields: [],
      pdfUrl: null,
      copy: { state: 'available', until: '2026-12-31T03:30:00.000Z', emailed: false, willEmail: true },
    });
    renderPage([locked({ codeOut: true }, signed), after]);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('You have already signed this document');
    expect(screen.getByText(/Enter a code to download your signed copy/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('6-digit code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('button', { name: 'Download Your Copy' })).toBeInTheDocument();
  });

  it('asks for a code when a download is refused for want of one', async () => {
    const user = userEvent.setup();
    const done = open({
      signer: { ...open().signer, status: 'completed' },
      fields: [],
      pdfUrl: null,
      copy: { state: 'available', until: '2026-12-31T03:30:00.000Z', emailed: false, willEmail: true },
    });
    const signedLocked = locked({}, { signer: { ...locked().signer, status: 'completed' } });
    postHandler = () => fail('ESIGN_CODE_REQUIRED', 'Enter your code first.', 403);
    renderPage([done, signedLocked]);
    await user.click(await screen.findByRole('button', { name: 'Download Your Copy' }));
    expect(await screen.findByRole('button', { name: 'Email Me a Code' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('a code asked for in the middle of signing', () => {
  it('keeps every answer, shows the code screen, then returns to the page with Finish focused', async () => {
    const user = userEvent.setup();
    let submitted = false;
    postHandler = (url, body) => {
      if (url.endsWith('/code')) {
        return body.action === 'enter'
          ? json({ data: { sentTo: null } })
          : json({ data: { sentTo: 'a***@e***.com' } });
      }
      submitted = true;
      return fail('ESIGN_CODE_REQUIRED', 'Enter your code first.', 403);
    };
    renderPage([open(), locked(), open()]);
    await user.type(await screen.findByLabelText(/Unit number/), 'Unit 9');
    await user.click(screen.getByLabelText(/I agree to sign this document electronically/));
    await user.click(screen.getByRole('button', { name: 'Finish' }));

    // The code screen replaces the page; nothing is told to the signer as an error.
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent("Confirm it's you");
    expect(submitted).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(/Your answers are kept\./)).toBeInTheDocument();
    const stored = JSON.parse(window.sessionStorage.getItem('esign-signing:sub-1:abc') ?? '{}');
    expect(stored.values?.txt?.value).toBe('Unit 9');

    await user.click(screen.getByRole('button', { name: 'Email Me a Code' }));
    await user.type(await screen.findByLabelText('6-digit code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByLabelText(/Unit number/)).toHaveValue('Unit 9');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Finish' })).toHaveFocus());
    expect(JSON.parse(window.sessionStorage.getItem('esign-signing:sub-1:abc') ?? '{}').values?.txt?.value).toBe('Unit 9');
  });

  it('does the same when declining is refused for want of a code, and keeps the reason', async () => {
    const user = userEvent.setup();
    postHandler = (url) => (url.endsWith('/code') ? json({ data: { sentTo: null } }) : fail('ESIGN_CODE_REQUIRED', 'Enter your code first.', 403));
    renderPage([open(), locked()]);
    await user.type(await screen.findByLabelText(/Unit number/), 'Unit 9');
    await user.click(screen.getByRole('button', { name: 'Decline' }));
    await user.type(await screen.findByLabelText('Reason (optional)'), 'Wrong unit');
    await user.click(screen.getByRole('button', { name: 'Decline to sign' }));
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent("Confirm it's you");
    expect(JSON.parse(window.sessionStorage.getItem('esign-signing:sub-1:abc') ?? '{}').values?.txt?.value).toBe('Unit 9');
  });

  it('does not greet them with the code refusal when they open Decline again', async () => {
    const user = userEvent.setup();
    postHandler = (url) => (url.endsWith('/code') ? json({ data: { sentTo: null } }) : fail('ESIGN_CODE_REQUIRED', 'Enter your code first.', 403));
    renderPage([open(), locked({ codeOut: true }), open()]);
    await user.click(await screen.findByRole('button', { name: 'Decline' }));
    await user.click(await screen.findByRole('button', { name: 'Decline to sign' }));
    await user.type(await screen.findByLabelText('6-digit code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(await screen.findByRole('button', { name: 'Decline' }));
    await screen.findByRole('button', { name: 'Decline to sign' });
    expect(screen.queryByText('Enter your code first.')).toBeNull();
  });

  it('does not wipe stored answers when a reload finds the page locked', async () => {
    window.sessionStorage.setItem(
      'esign-signing:sub-1:abc',
      JSON.stringify({ values: { txt: { fieldId: 'txt', type: 'text', value: 'Unit 9', signedAt: 'x' } } }),
    );
    renderPage([locked()]);
    await screen.findByRole('heading', { level: 1 });
    expect(JSON.parse(window.sessionStorage.getItem('esign-signing:sub-1:abc') ?? '{}').values?.txt?.value).toBe('Unit 9');
  });
});

describe('other signing states', () => {
  it('shows the sender\'s reason for canceling as plain quoted text', async () => {
    renderPage([
      open({
        submission: { ...open().submission, status: 'cancelled', effectiveStatus: 'cancelled' },
        fields: [],
        pdfUrl: null,
        cancelReason: 'Wrong unit.\n<b>Send again</b>',
      }),
    ]);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('This request was canceled');
    const quote = screen.getByText(/Wrong unit\./, { selector: 'blockquote' });
    expect(quote).toHaveTextContent('<b>Send again</b>');
    expect(quote.querySelector('b')).toBeNull();
    expect(quote.className).toContain('whitespace-pre-wrap');
    expect(quote.className).toContain('break-words');
  });

  it('shows it to someone who had already signed, too', async () => {
    renderPage([
      open({
        signer: { ...open().signer, status: 'completed' },
        submission: { ...open().submission, status: 'cancelled', effectiveStatus: 'cancelled' },
        fields: [],
        pdfUrl: null,
        cancelReason: 'Wrong unit.',
      }),
    ]);
    expect(await screen.findByText('Wrong unit.', { selector: 'blockquote' })).toBeInTheDocument();
    expect(screen.getByText('Reason given by Sunset Condos')).toBeInTheDocument();
  });

  it.each([
    [422, 'This association is no longer active, so this document cannot be signed.'],
    [403, 'Not available during a support session'],
  ])('does not call a good link dead when the server refuses it with %s', async (status, message) => {
    fetchMock.mockImplementation(() => fail('X', message, status));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SigningPage />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByText('This link does not work')).toBeNull();
    expect(screen.queryByRole('button', { name: /try again/i })).toBeNull();
  });

  it('draws no quote when the sender gave no reason', async () => {
    renderPage([
      open({ submission: { ...open().submission, status: 'cancelled', effectiveStatus: 'cancelled' }, fields: [], pdfUrl: null }),
    ]);
    await screen.findByRole('heading', { level: 1 });
    expect(document.querySelector('blockquote')).toBeNull();
  });

  it('says the link does not work, and offers no retry, when the server refuses it', async () => {
    fetchMock.mockImplementation(() => fail('NOT_FOUND', 'This link is not valid. Ask the sender for a new one.', 404));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <SigningPage />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('This link does not work');
    expect(screen.getByText('This link is not valid. Ask the sender for a new one.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /try again/i })).toBeNull();
  });
});

describe('when a good code does not open the page', () => {
  it('says the browser did not keep it, rather than showing the same form again in silence', async () => {
    const user = userEvent.setup();
    renderPage([locked()]);
    await user.type(await askForCode(user), '123456');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('this browser did not save it. Allow cookies');
  });
});

describe('a link that is only busy', () => {
  it.each([429, 500])('a %s can be tried again, and is never called a dead link', async (status) => {
    fetchMock.mockImplementation(() => fail('X', 'Too many requests', status));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SigningPage />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByText('This link does not work')).toBeNull();
  });
});

describe('code screen accessibility', () => {
  it('has no axe violations with the form showing', async () => {
    const user = userEvent.setup();
    const { container } = renderPage([locked({ codeOut: true })]);
    // Axe over an empty page passes, so prove the screen rendered first.
    expect(await screen.findByLabelText('6-digit code')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
    expect((await axe(container)).violations.map((v) => v.id)).toEqual([]);
    await user.click(screen.getByRole('button', { name: /Send a New Code/ }));
  });

  it('has no axe violations before a code is asked for', async () => {
    const { container } = renderPage([locked()]);
    expect(await screen.findByRole('button', { name: 'Email Me a Code' })).toBeInTheDocument();
    expect((await axe(container)).violations.map((v) => v.id)).toEqual([]);
  });

  it('probe: axe reaches this screen (an unlabeled input is reported)', async () => {
    const { container } = renderPage([locked({ codeOut: true })]);
    const input = await screen.findByLabelText('6-digit code');
    input.removeAttribute('id');
    expect((await axe(container)).violations.map((v) => v.id)).toContain('label');
  });
});
