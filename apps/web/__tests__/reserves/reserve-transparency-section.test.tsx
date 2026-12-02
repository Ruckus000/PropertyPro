/**
 * Tests for the reserve-transparency card presentation.
 *
 * Two legal-review invariants are locked here (see the 2026-07-20 redlines):
 *
 *  1. The RUL badge must NEVER render an adequacy traffic-light. Every band
 *     maps to a NON-VALENT StatusBadge key — no `compliant` / `overdue` /
 *     `due_soon` (success/danger/warning). The keys must exist in
 *     STATUS_CONFIG and resolve to a non-valent variant.
 *  2. The funding-figures disclaimer must render beneath the entered cost pair
 *     so the two dollar figures never imply a shortfall/adequacy verdict.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { ReserveAssetCard, ReserveTransparencySection, rulBadge } from '@/components/reserves/reserve-transparency-section';
import type { ReserveAssetRecord, ReserveAssetRulBand } from '@/components/reserves/types';
import { STATUS_CONFIG } from '@/lib/constants/status';
import { PageAsOfProvider, usePageAsOf } from '@/components/layout/page-as-of';
import {
  RESERVE_FUNDING_FIGURES_DISCLAIMER,
  RESERVE_TRANSPARENCY_DISCLAIMER,
} from '@/lib/constants/reserve-disclaimers';

const { useReserveAssetsMock } = vi.hoisted(() => ({ useReserveAssetsMock: vi.fn() }));
vi.mock('@/hooks/use-reserve-assets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/use-reserve-assets')>()),
  useReserveAssets: useReserveAssetsMock,
}));

const VALENT_KEYS = new Set(['compliant', 'overdue', 'due_soon', 'pending', 'completed', 'rejected']);
const VALENT_VARIANTS = new Set(['success', 'danger', 'warning']);
const ALL_BANDS: ReserveAssetRulBand[] = ['healthy', 'aware', 'urgent', 'past_life'];

describe('rulBadge — non-valent status keys', () => {
  it.each(ALL_BANDS)('band %s maps to a non-valent StatusBadge key that exists in STATUS_CONFIG', (band) => {
    const { status } = rulBadge(band, 5);

    // The key must be defined in the single-source-of-truth config...
    const entry = (STATUS_CONFIG as Record<string, { variant: string }>)[status];
    expect(entry, `status key "${status}" must exist in STATUS_CONFIG`).toBeDefined();

    // ...and must not be one of the adequacy traffic-light keys/variants.
    expect(VALENT_KEYS.has(status)).toBe(false);
    expect(VALENT_VARIANTS.has(entry!.variant)).toBe(false);
  });

  it('keeps neutral time-remaining labels (no condition/adequacy words)', () => {
    expect(rulBadge('past_life', -3).label).toBe('Past expected life');
    expect(rulBadge('urgent', 0).label).toBe('Due this year');
    expect(rulBadge('urgent', 2).label).toBe('2 yrs left');
    expect(rulBadge('aware', 4).label).toBe('4 yrs left');
    expect(rulBadge('healthy', 12).label).toBe('12 yrs left');
  });
});

function renderCard(overrides: Partial<ReserveAssetRecord> = {}) {
  const asset: ReserveAssetRecord = {
    id: 1,
    communityId: 1,
    name: 'Main Roof',
    category: 'roof',
    yearInstalled: 2015,
    usefulLifeYears: 25,
    replacementCostCents: 5_000_000,
    currentReserveCents: 1_200_000,
    notes: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    rulBand: 'healthy',
    yearsRemaining: 14,
    endOfLifeYear: 2040,
    ...overrides,
  };
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <ReserveAssetCard asset={asset} communityId={1} canManage onEdit={() => {}} />
    </QueryClientProvider>,
  );
}

describe('ReserveAssetCard — funding-figures disclaimer', () => {
  it('renders the funding-figures disclaimer beneath the entered cost pair', () => {
    renderCard();
    expect(screen.getByText(RESERVE_FUNDING_FIGURES_DISCLAIMER)).toBeInTheDocument();
  });

  it('still renders the disclaimer when only one dollar figure is entered', () => {
    renderCard({ replacementCostCents: 5_000_000, currentReserveCents: null });
    expect(screen.getByText(RESERVE_FUNDING_FIGURES_DISCLAIMER)).toBeInTheDocument();
  });

  it('omits the disclaimer when the association entered no dollar figures', () => {
    renderCard({ replacementCostCents: null, currentReserveCents: null });
    expect(screen.queryByText(RESERVE_FUNDING_FIGURES_DISCLAIMER)).toBeNull();
  });
});

const ASSET: ReserveAssetRecord = {
  id: 1,
  communityId: 1,
  name: 'Main Roof',
  category: 'roof',
  yearInstalled: 2015,
  usefulLifeYears: 25,
  replacementCostCents: null,
  currentReserveCents: null,
  notes: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  rulBand: 'healthy',
  yearsRemaining: 14,
  endOfLifeYear: 2040,
};

function renderSection(state: Record<string, unknown>, canManage: boolean) {
  useReserveAssetsMock.mockReturnValue({ data: undefined, isLoading: false, isError: false, refetch: vi.fn(), ...state });
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ReserveTransparencySection communityId={1} canManage={canManage} />
    </QueryClientProvider>,
  );
}

describe('ReserveTransparencySection — page frame', () => {
  it('paints the title as the one h1 and keeps the disclaimer visible in every state', () => {
    for (const state of [{ isLoading: true }, { isError: true }, { data: [] }, { data: [ASSET] }]) {
      const { unmount } = renderSection(state, true);
      expect(screen.getAllByRole('heading', { level: 1, name: 'Reserve Register' })).toHaveLength(1);
      // The old section h2 duplicated the title.
      expect(screen.queryByRole('heading', { level: 2, name: 'Reserve Register' })).toBeNull();
      expect(screen.getByText(RESERVE_TRANSPARENCY_DISCLAIMER)).toBeInTheDocument();
      unmount();
    }
  });

  it('manager: Add Asset is in the header once there are assets, and only in the empty state while empty', () => {
    const { unmount } = renderSection({ data: [ASSET] }, true);
    const header = document.querySelector('[data-page-header]') as HTMLElement;
    expect(header.textContent).toContain('Add Asset');
    expect(screen.getAllByRole('button', { name: 'Add Asset' })).toHaveLength(1);
    unmount();

    renderSection({ data: [] }, true);
    expect((document.querySelector('[data-page-header]') as HTMLElement).textContent).not.toContain('Add Asset');
    expect(screen.getAllByRole('button', { name: 'Add Asset' })).toHaveLength(1);
  });

  it('resident: no Add Asset anywhere', () => {
    renderSection({ data: [ASSET] }, false);
    expect(screen.queryByRole('button', { name: 'Add Asset' })).toBeNull();
  });
});

function StampProbe() {
  const at = usePageAsOf();
  return <p data-testid="as-of">{at ? at.toISOString() : 'none'}</p>;
}

describe('ReserveTransparencySection running head', () => {
  const stamped = (state: Record<string, unknown>) => {
    useReserveAssetsMock.mockReturnValue({ data: undefined, isLoading: false, isError: false, refetch: vi.fn(), ...state });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <PageAsOfProvider>
          <StampProbe />
          <ReserveTransparencySection communityId={1} canManage />
        </PageAsOfProvider>
      </QueryClientProvider>,
    );
  };

  it('stamps the strip with when the register was read', () => {
    stamped({ data: [ASSET], dataUpdatedAt: 1_790_000_000_000 });
    expect(screen.getByTestId('as-of')).toHaveTextContent(new Date(1_790_000_000_000).toISOString());
  });

  it('has no stamp when the load failed', () => {
    stamped({ isError: true, dataUpdatedAt: 1_790_000_000_000 });
    expect(screen.getByTestId('as-of')).toHaveTextContent('none');
  });

  it('has no stamp when a refetch failed over cached assets', () => {
    stamped({ data: [ASSET], isError: true, dataUpdatedAt: 1_790_000_000_000 });
    expect(screen.getByTestId('as-of')).toHaveTextContent('none');
  });
});
