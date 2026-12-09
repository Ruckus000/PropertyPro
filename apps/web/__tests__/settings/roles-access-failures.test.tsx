/**
 * A failed promote or board designation says what the server said. These use
 * the REAL role-management hooks over a stubbed `fetch`, because the words
 * only survive if the hooks throw `ApiRequestError` (what `failureMessage`
 * passes through); a mocked hook would hide exactly that.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { RolesAccessClient } from '@/components/settings/RolesAccessClient';

const ROSTER = [
  { userId: 'root1', fullName: 'Root Rita', role: 'root_manager' },
  { userId: 'pm1', fullName: 'PM Pat', role: 'property_manager' },
  { userId: 'res1', fullName: 'Resident Rey', role: 'resident' },
];

const SERVER_WORDS = 'Only the root manager can manage roles.';

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return jsonResponse(403, { error: { message: SERVER_WORDS, code: 'FORBIDDEN' } });
      }
      return jsonResponse(200, { data: ROSTER });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RolesAccessClient communityId={42} communityType="condo_718" currentRootUserId="root1" />
    </QueryClientProvider>,
  );
}

describe('role-management failures show the server’s words', () => {
  it('promote: the banner carries the server’s reason, without a doubled "Please try again."', async () => {
    renderClient();
    fireEvent.click(await screen.findByTestId('member-promote-res1'));
    const reason = await screen.findByText(SERVER_WORDS);
    expect(reason).toBeInTheDocument();
    const title = screen.getByText('We couldn’t promote that member');
    expect(title.textContent).not.toMatch(/try again/i);
    expect(document.body.textContent ?? '').not.toMatch(/[a-z]+_[a-z]+/);
  });

  it('board designation: the banner carries the server’s reason', async () => {
    renderClient();
    fireEvent.click(await screen.findByTestId('board-member-res1'));
    await waitFor(() => expect(screen.getByText(SERVER_WORDS)).toBeInTheDocument());
    expect(screen.getByText('We couldn’t update the designation')).toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(/[a-z]+_[a-z]+/);
  });
});
