/**
 * Portfolio Templates' four failure alerts (save, rename, delete, apply), driven
 * through the REAL hooks with `fetch` stubbed. The sibling
 * PortfolioTemplatesManager.test.tsx mocks the hooks, so it cannot see what the
 * hooks throw; this file is where "a request that never got an answer shows the
 * browser's 'Failed to fetch'" is pinned.
 *
 * Each alert, two ways: the network fails (fetch rejects with the browser's
 * TypeError) and the page says what happened in its own words; the server
 * refuses (an error envelope) and the page shows the server's words.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PortfolioTemplatesManager } from '@/components/pm/portfolio/PortfolioTemplatesManager';

const COMMUNITIES = [
  { communityId: 1, name: 'Sunset Condos' },
  { communityId: 2, name: 'Palm Shores' },
];

const TEMPLATE = {
  id: 11,
  name: 'Coastal',
  siteLogoPath: null,
  createdAt: '2026-02-03T12:00:00.000Z',
  updatedAt: '2026-02-03T12:00:00.000Z',
  branding: {},
};

type Failure = 'network' | 'refused';

/** The list loads; every write fails the way `failure` says. */
function stubFetch(failure: Failure) {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (!init?.method || init.method === 'GET') {
      return new Response(JSON.stringify({ data: { templates: [TEMPLATE] } }), { status: 200 });
    }
    if (failure === 'network') throw new TypeError('Failed to fetch');
    return new Response(
      JSON.stringify({ error: { code: 'CONFLICT', message: 'The server said no to this.' } }),
      { status: 409 },
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderManager() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />
    </QueryClientProvider>,
  );
}

async function loaded() {
  await screen.findByText('Coastal');
}

const ACTIONS: Record<string, { run: () => Promise<void>; networkWords: RegExp }> = {
  save: {
    run: async () => {
      fireEvent.change(screen.getByTestId('create-name'), { target: { value: 'Harbor' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save as template' }));
    },
    networkWords: /We couldn.t save this template\. Please try again\./,
  },
  rename: {
    run: async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
      fireEvent.change(screen.getByLabelText('New template name'), { target: { value: 'Harbor' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    },
    networkWords: /We couldn.t rename this template\. Please try again\./,
  },
  delete: {
    run: async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete template' }));
    },
    networkWords: /We couldn.t delete .Coastal.\. Please try again\./,
  },
  apply: {
    run: async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
      fireEvent.click(screen.getAllByRole('checkbox')[0]!);
      fireEvent.click(screen.getByRole('button', { name: /apply to 1 community/i }));
      fireEvent.click(screen.getByRole('button', { name: /confirm — replace branding/i }));
    },
    networkWords: /We couldn.t apply this template\. Please try again\./,
  },
};

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Portfolio Templates failure words', () => {
  for (const [name, action] of Object.entries(ACTIONS)) {
    it(`${name}: a request that never got an answer says what happened, never "Failed to fetch"`, async () => {
      const fetchMock = stubFetch('network');
      renderManager();
      await loaded();
      await action.run();
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(action.networkWords);
      expect(document.body.textContent).not.toContain('Failed to fetch');
      // The write really went out (the stub, not a disabled button, produced this).
      expect(fetchMock.mock.calls.some(([, init]) => init?.method && init.method !== 'GET')).toBe(true);
    });

    it(`${name}: a refusal shows the server's own words`, async () => {
      stubFetch('refused');
      renderManager();
      await loaded();
      await action.run();
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('The server said no to this.'));
    });
  }
});
