/**
 * The join-community page on the focus template: search, choose, send, and the
 * requester's own list. Hooks are mocked at the data boundary; the search's
 * fetch is stubbed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mutateMock = vi.fn();
const useCreateJoinRequestMock = vi.fn();
const useMyJoinRequestsMock = vi.fn();

vi.mock('@/hooks/use-join-requests', () => ({
  useCreateJoinRequest: () => useCreateJoinRequestMock(),
  useMyJoinRequests: () => useMyJoinRequestsMock(),
}));

import { JoinCommunityPage } from '../../src/components/join-requests/join-community-page';
import { ApiRequestError } from '../../src/lib/api/request-json';

const results = [
  { id: 4, name: 'Sunset Condos', city: 'Miami', state: 'FL', communityType: 'condo_718', memberCount: 12 },
];

function setCreate(state: { error?: Error | null; isPending?: boolean } = {}) {
  useCreateJoinRequestMock.mockReturnValue({
    mutate: mutateMock,
    isPending: state.isPending ?? false,
    error: state.error ?? null,
  });
}

function setMine(data: unknown[] | undefined, extra: Record<string, unknown> = {}) {
  useMyJoinRequestsMock.mockReturnValue({
    data,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    ...extra,
  });
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <JoinCommunityPage />
    </QueryClientProvider>,
  );
}

async function search() {
  fireEvent.change(screen.getByRole('textbox', { name: 'Search for your community' }), {
    target: { value: 'Sunset' },
  });
  return screen.findByText('Sunset Condos', undefined, { timeout: 2000 });
}

describe('JoinCommunityPage', () => {
  beforeEach(() => {
    mutateMock.mockReset();
    setCreate();
    setMine([]);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: results }) }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('opens with the heading and the search section', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Join a community' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Find your community' })).toBeDefined();
    expect(screen.getByRole('textbox', { name: 'Search for your community' })).toBeDefined();
  });

  it('shows the type word, not the stored value, with an outline request button', async () => {
    renderPage();
    await search();
    expect(screen.getByText(/Condo §718 · Miami, FL/)).toBeDefined();
    expect(screen.queryByText(/condo_718/)).toBeNull();
    const button = screen.getByRole('button', { name: 'Request to join' });
    expect(button.className).toContain('border-edge');
  });

  it('shows the details section after choosing, and Back returns to the search', async () => {
    renderPage();
    await search();
    fireEvent.click(screen.getByRole('button', { name: 'Request to join' }));
    expect(screen.getByRole('heading', { name: 'Your details for Sunset Condos' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Send request' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { name: 'Find your community' })).toBeDefined();
  });

  it('keeps the unit and shows the server words when a send is refused', async () => {
    const { rerender } = renderPage();
    await search();
    fireEvent.click(screen.getByRole('button', { name: 'Request to join' }));
    fireEvent.change(screen.getByLabelText(/Unit identifier/), { target: { value: 'Unit 9' } });

    setCreate({
      error: new ApiRequestError('You already have a pending request for this community.', {
        status: 409,
      }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    // A re-render with the failed mutation, as react-query would deliver it.
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <JoinCommunityPage />
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(screen.getByText('You already have a pending request for this community.')).toBeDefined(),
    );
    expect((screen.getByLabelText(/Unit identifier/) as HTMLInputElement).value).toBe('Unit 9');
  });

  it('announces success as a status', async () => {
    renderPage();
    await search();
    fireEvent.click(screen.getByRole('button', { name: 'Request to join' }));
    fireEvent.change(screen.getByLabelText(/Unit identifier/), { target: { value: 'Unit 9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    const [, options] = mutateMock.mock.calls[0]!;
    act(() => options.onSuccess());
    const notice = await screen.findByRole('status');
    expect(notice.textContent).toContain('Request submitted');
    // Announced and reachable: focus moves to the notice.
    expect(notice.parentElement).toBe(document.activeElement);
  });

  it('moves focus to the unit field when the details open', async () => {
    renderPage();
    await search();
    fireEvent.click(screen.getByRole('button', { name: 'Request to join' }));
    expect(document.activeElement).toBe(screen.getByLabelText(/Unit identifier/));
  });

  it('on Back returns to the same query and results, with focus in the search field', async () => {
    renderPage();
    await search();
    fireEvent.click(screen.getByRole('button', { name: 'Request to join' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    const field = screen.getByRole('textbox', { name: 'Search for your community' }) as HTMLInputElement;
    expect(field.value).toBe('Sunset');
    expect(screen.getByText('Sunset Condos')).toBeDefined();
    expect(document.activeElement).toBe(field);
  });

  it('does not say "No communities found" before the search has run', async () => {
    let resolve!: (v: unknown) => void;
    (fetch as ReturnType<typeof vi.fn>).mockReturnValue(new Promise((r) => (resolve = r)));
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search for your community' }), {
      target: { value: 'Su' },
    });
    expect(screen.queryByText(/No communities found/)).toBeNull();
    expect(screen.getByText('Searching…')).toBeDefined();
    await waitFor(() => expect(fetch).toHaveBeenCalled(), { timeout: 2000 });
    expect(screen.queryByText(/No communities found/)).toBeNull();
    await act(async () => resolve({ ok: true, json: async () => ({ data: [] }) }));
    expect(await screen.findByText(/No communities found/)).toBeDefined();
  });

  it('names the row for the request button without changing its name', async () => {
    renderPage();
    await search();
    const button = screen.getByRole('button', { name: 'Request to join' });
    expect(button.getAttribute('aria-describedby')).toBe(
      screen.getByText('Sunset Condos').id,
    );
  });

  it('lists requests with a glyph word for each status', () => {
    const base = {
      communityId: 1,
      communityName: 'Sunset Condos',
      unitIdentifier: '101',
      residentType: 'owner',
      reviewNotes: null,
      reviewedAt: null,
      createdAt: '2026-11-18T15:00:00.000Z',
    };
    setMine([
      { ...base, id: 1, status: 'pending' },
      { ...base, id: 2, status: 'approved' },
      { ...base, id: 3, status: 'denied' },
    ]);
    renderPage();
    expect(screen.getByText('Waiting for review')).toBeDefined();
    expect(screen.getByText('Approved')).toBeDefined();
    expect(screen.getByText('Not approved')).toBeDefined();
  });

  it('draws no Your requests section when there are none', () => {
    renderPage();
    expect(screen.queryByRole('heading', { name: 'Your requests' })).toBeNull();
  });

  it('draws a section error with a retry when the requests cannot load', () => {
    setMine(undefined, { isError: true });
    renderPage();
    expect(screen.getByText("We couldn't load your requests.")).toBeDefined();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeDefined();
  });
});
