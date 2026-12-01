/**
 * D11 (2026-11-20 resident review): Cmd-K and mobile search must show Payments
 * to a unit owner. Both called `useFilteredRegistry` without `isUnitOwner`, so
 * the `owner_or_admin` gate failed closed and owners lost Payments while the
 * sidebar showed it. The fix plumbs `isUnitOwner` through; tenants stay hidden.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { CommunityFeatures } from '@propertypro/shared';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
}));

// The server data search is not under test; keep it inert.
vi.mock('@/hooks/use-data-search', () => ({
  useDataSearch: () => ({ groups: [], search: vi.fn(), reset: vi.fn(), isSearching: false }),
}));

// No recent pages: mobile search then renders its "getting started" list,
// which leads with Payments for residents.
vi.mock('@/hooks/use-recent-pages', () => ({
  useRecentPages: () => ({ recentPages: [], addPage: vi.fn() }),
}));

import { CommandPalette } from '@/components/command-palette/CommandPalette';
import { MobileSearchContent } from '@/components/mobile/MobileSearchContent';

const FINANCE_ON = { hasFinance: true } as unknown as CommunityFeatures;

function renderPalette(isUnitOwner: boolean, designation?: string | null) {
  render(
    <CommandPalette
      open
      onOpenChange={() => {}}
      communityId={42}
      role="resident"
      isUnitOwner={isUnitOwner}
      designation={designation}
      features={FINANCE_ON}
      resourceAccess={null}
      enableGlobalShortcut={false}
    />,
  );
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'pay' } });
}

describe('CommandPalette — Payments for owners (D11)', () => {
  it('shows Payments to a unit owner', () => {
    renderPalette(true);
    expect(screen.getByRole('option', { name: /payments/i })).toBeInTheDocument();
  });

  it('hides Payments from a tenant', () => {
    renderPalette(false);
    expect(screen.queryByRole('option', { name: /payments/i })).not.toBeInTheDocument();
  });
});

function renderMobileSearch(isUnitOwner: boolean, designation: string | null = null) {
  render(
    <MobileSearchContent
      communityId={42}
      role="resident"
      isUnitOwner={isUnitOwner}
      designation={designation}
      features={FINANCE_ON}
      resourceAccess={{} as never}
    />,
  );
}

describe('MobileSearchContent — Payments for owners (D11)', () => {
  it('shows Payments to a unit owner', () => {
    renderMobileSearch(true);
    expect(screen.getByText('Payments')).toBeInTheDocument();
  });

  it('hides Payments from a tenant', () => {
    renderMobileSearch(false);
    expect(screen.queryByText('Payments')).not.toBeInTheDocument();
  });
});

const COMPLIANCE_ON = { hasCompliance: true } as unknown as CommunityFeatures;

describe('Compliance for a unit owner with a board seat', () => {
  function palette(isUnitOwner: boolean, designation: string | null) {
    render(
      <CommandPalette
        open
        onOpenChange={() => {}}
        communityId={42}
        role="resident"
        isUnitOwner={isUnitOwner}
        designation={designation}
        features={COMPLIANCE_ON}
        resourceAccess={null}
        enableGlobalShortcut={false}
      />,
    );
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'compliance' } });
  }

  it('palette: shown to an owner with a seat', () => {
    palette(true, 'board_member');
    expect(screen.getByRole('option', { name: /compliance dashboard/i })).toBeInTheDocument();
  });

  it('palette: hidden from an owner with no seat and from a tenant with one', () => {
    palette(true, null);
    expect(screen.queryByRole('option', { name: /compliance dashboard/i })).not.toBeInTheDocument();
  });

  it('palette: hidden from a tenant with a seat', () => {
    palette(false, 'board_member');
    expect(screen.queryByRole('option', { name: /compliance dashboard/i })).not.toBeInTheDocument();
  });

  it('mobile search passes the seat through', () => {
    render(
      <MobileSearchContent
        communityId={42}
        role="resident"
        isUnitOwner
        designation="board_president"
        features={COMPLIANCE_ON}
        resourceAccess={{} as never}
      />,
    );
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'compliance' } });
    expect(screen.getByText('Compliance Dashboard')).toBeInTheDocument();
  });
});
