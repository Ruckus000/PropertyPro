/**
 * E-Sign and the document editor: a failed request says so, and the editor's
 * save mark tells the truth. Real hooks; only `fetch` is stubbed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const { toastMock, pushMock } = vi.hoisted(() => ({
  toastMock: { error: vi.fn(), success: vi.fn() },
  pushMock: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: toastMock }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, refresh: vi.fn(), replace: vi.fn() }),
}));
// The PDF viewer and the rich text editor are lazy and irrelevant here.
vi.mock('next/dynamic', () => ({ default: () => () => null }));
vi.mock('@/components/documents/author/document-link-picker', () => ({ DocumentLinkPicker: () => null }));

import { StepDocument } from '@/components/esign/builder/step-document';
import { SubmissionDetail } from '@/components/esign/submission-detail';
import { TemplateDetailClient } from '@/app/(authenticated)/esign/templates/[id]/template-detail-client';
import { AuthorEditorClient } from '@/components/documents/author/author-editor-client';
import { useAutosave } from '@/hooks/use-document-draft';

type Call = { url: string; method: string };
let calls: Call[];
let bodies: string[];
let routes: Array<{ match: (c: Call) => boolean; status: number; body: unknown }>;
const on = (match: (c: Call) => boolean, status: number, body: unknown) =>
  routes.push({ match, status, body });
const refusal = { error: { code: 'CONFLICT', message: 'Refused.' } };

const wrapper = ({ children }: { children: ReactNode }) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

beforeEach(() => {
  vi.clearAllMocks();
  calls = [];
  bodies = [];
  routes = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), method: init?.method ?? 'GET' };
    calls.push(call);
    if (init?.body) bodies.push(String(init.body));
    const route = routes.find((r) => r.match(call));
    return new Response(JSON.stringify(route?.body ?? { data: [] }), {
      status: route?.status ?? 200,
      headers: { 'content-type': 'application/json' },
    });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('picking a document from the library', () => {
  const step = () => <StepDocument communityId={42} document={null} onPick={vi.fn()} onClear={vi.fn()} />;

  it('a failed load is not an empty library', async () => {
    on(() => true, 500, refusal);
    render(step(), { wrapper });
    await userEvent.click(screen.getByRole('tab', { name: 'Use a document you have' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("couldn't load your documents");
    expect(screen.queryByText('No PDFs in your library yet')).toBeNull();
  });

  it('control: an empty library still reads as empty', async () => {
    on(() => true, 200, { data: { data: [], pagination: { nextCursor: null, hasMore: false, pageSize: 50 } } });
    render(step(), { wrapper });
    await userEvent.click(screen.getByRole('tab', { name: 'Use a document you have' }));
    expect(await screen.findByText('No PDFs in your library yet')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('a signing request', () => {
  beforeEach(() => {
    on((c) => c.method === 'GET', 200, {
      data: {
        submission: {
          id: 7, externalId: 'ext', messageSubject: 'Proxy', status: 'pending', effectiveStatus: 'pending',
          signingOrder: 'parallel', createdAt: '2026-11-01T12:00:00Z', expiresAt: null, completedAt: null,
          sendEmail: true, requireCode: false, updatedAt: '2026-11-01T12:00:00Z',
        },
        signers: [{
          id: 3, name: 'Olivia', email: 'o@x.test', role: 'owner', status: 'pending', codeWaived: false, codeState: 'none', sortOrder: 0,
          reminderCount: 0, lastReminderAt: null, completedAt: null,
        }],
        events: [], previewPdfUrl: null, sourcePdfUrl: null, downloadUrl: null, canManage: true,
      },
    });
  });
  const detail = () => render(<SubmissionDetail communityId={42} submissionId={7} />, { wrapper });

  it('says a reminder was refused', async () => {
    on((c) => c.method !== 'GET', 409, refusal);
    detail();
    await userEvent.click(await screen.findByRole('button', { name: /send reminder/i }));
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith('Refused.'));
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it('says a reminder was sent', async () => {
    detail();
    await userEvent.click(await screen.findByRole('button', { name: /send reminder/i }));
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Reminder sent to Olivia.'));
  });

  it('says a cancel was refused, inside the dialog, which stays open', async () => {
    on((c) => c.method !== 'GET', 409, refusal);
    detail();
    await userEvent.click(await screen.findByRole('button', { name: /cancel request/i }));
    const buttons = await screen.findAllByRole('button', { name: /cancel request/i });
    await userEvent.click(buttons.at(-1)!);
    expect((await screen.findByRole('alert')).textContent).toBe('Refused.');
    expect(screen.getByRole('alertdialog')).toBeDefined();
  });
});

it('a refused archive says so and stays on the template', async () => {
  on((c) => c.method === 'GET', 200, {
    data: {
      id: 5, name: 'Proxy Form', description: null, status: 'active', templateType: 'proxy',
      sourceDocumentPath: null, fieldsSchema: { fields: [], signerRoles: [] }, createdAt: '2026-01-15T00:00:00Z',
    },
  });
  on((c) => c.method !== 'GET', 409, refusal);
  render(<TemplateDetailClient communityId={42} templateId={5} />, { wrapper });
  await userEvent.click(await screen.findByRole('button', { name: 'More actions' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Archive' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Archive' }));
  await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith('Refused.'));
  expect(pushMock).not.toHaveBeenCalled();
});

describe('autosave', () => {
  it('records when a save succeeded', async () => {
    const { result } = renderHook(() => useAutosave(42, 1, 1), { wrapper });
    expect(result.current.savedAt).toBeNull();
    act(() => result.current.schedule({ title: 'a' }));
    await waitFor(() => expect(result.current.savedAt).toBeInstanceOf(Date));
  });

  it('does not record a save that failed', async () => {
    on((c) => c.method !== 'GET', 500, refusal);
    const { result } = renderHook(() => useAutosave(42, 1, 1), { wrapper });
    act(() => result.current.schedule({ title: 'a' }));
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.savedAt).toBeNull();
  });
});

describe('autosave after a failure', () => {
  it('tries again by itself and saves the edit it could not save', async () => {
    let down = true;
    routes.push({ match: (c) => c.method === 'PATCH' && down, status: 500, body: refusal });
    const { result } = renderHook(() => useAutosave(42, 1, 5), { wrapper });
    act(() => result.current.schedule({ title: 'kept' }));
    await waitFor(() => expect(result.current.error).not.toBeNull());
    down = false;
    await waitFor(() => expect(result.current.savedAt).toBeInstanceOf(Date));
    expect(bodies.at(-1)).toContain('kept');
  });

  it.each([
    [403, 1],
    [404, 1],
  ])('does not keep asking after a refusal (%i)', async (status, sends) => {
    routes.push({ match: (c) => c.method === 'PATCH', status, body: refusal });
    const { result } = renderHook(() => useAutosave(42, 1, 5), { wrapper });
    act(() => result.current.schedule({ title: 'x' }));
    await waitFor(() => expect(result.current.error).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(sends);
  });

  it('does keep asking when the server is only busy (429)', async () => {
    routes.push({ match: (c) => c.method === 'PATCH', status: 429, body: refusal });
    const { result } = renderHook(() => useAutosave(42, 1, 5), { wrapper });
    act(() => result.current.schedule({ title: 'x' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH').length).toBeGreaterThan(2));
  });

  it('does not retry after the editor was closed while the save was on its way', async () => {
    // Held open until the editor is gone: only then does the failure arrive.
    let answer = () => undefined as void;
    let sent = 0;
    vi.stubGlobal('fetch', async () => {
      sent += 1;
      await new Promise<void>((resolve) => { answer = resolve; });
      return new Response(JSON.stringify(refusal), { status: 500 });
    });
    const { result, unmount } = renderHook(() => useAutosave(42, 1, 5), { wrapper });
    act(() => result.current.schedule({ title: 'x' }));
    await waitFor(() => expect(sent).toBe(1));
    unmount();
    answer();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(sent).toBe(1);
  });
});

describe('the editor save mark', () => {
  beforeEach(() => {
    on((c) => c.method === 'GET', 200, {
      data: {
        title: 'Rules', bodyHtml: '<p>x</p>', coverSheetEnabled: false, letterheadOptions: {},
        lastEditorId: null, lastEditedAt: null,
      },
    });
  });
  const edit = async () => {
    render(<AuthorEditorClient communityId={42} draftId={5} currentUserId="u" />, { wrapper });
    expect(await screen.findByText('Not saved yet')).toBeVisible();
    await userEvent.click(screen.getByRole('checkbox', { name: /cover sheet/i }));
  };

  it('reads Saved after an autosave', async () => {
    await edit();
    expect(await screen.findByText(/^Saved · /, {}, { timeout: 9000 })).toBeVisible();
  }, 15000);

  it('a refusal says the changes are not saved, and promises no retry', async () => {
    on((c) => c.method !== 'GET', 403, refusal);
    await edit();
    await screen.findByText('Not saved', {}, { timeout: 9000 });
    expect(toastMock.error).toHaveBeenLastCalledWith('Your changes are not saved. Refused.', { id: 'draft-autosave' });
  }, 15000);

  it('an idle editor does not write at all', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    try {
      render(<AuthorEditorClient communityId={42} draftId={5} currentUserId="u" />, { wrapper });
      await act(() => vi.advanceTimersByTimeAsync(40_000));
      expect(calls.filter((c) => c.method === 'PATCH').length).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads Not saved after an autosave that failed', async () => {
    on((c) => c.method !== 'GET', 500, refusal);
    await edit();
    expect(await screen.findByText('Not saved', {}, { timeout: 9000 })).toBeVisible();
    expect(toastMock.error).toHaveBeenLastCalledWith(expect.stringContaining("We'll keep trying"), { id: 'draft-autosave' });
  }, 15000);
});
