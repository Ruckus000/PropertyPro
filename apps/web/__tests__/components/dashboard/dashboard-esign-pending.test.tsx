import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DashboardEsignPending,
  timeLeftWords,
  type EsignPendingItem,
} from '@/components/dashboard/dashboard-esign-pending';

vi.mock('@/components/dashboard/apartment-metrics', () => ({ ApartmentMetricsCards: () => null }));
vi.mock('@/components/dashboard/dashboard-announcements', () => ({ DashboardAnnouncements: () => null }));

import { ApartmentDashboard } from '@/components/dashboard/apartment-dashboard';
import type { ApartmentMetrics } from '@/lib/queries/apartment-metrics';

const NOW = new Date('2026-12-01T12:00:00Z');

function item(over: Partial<EsignPendingItem> = {}): EsignPendingItem {
  return {
    signerId: 1,
    title: 'Lease Addendum',
    expiresAt: '2026-12-04T12:00:00Z',
    submissionExternalId: 'sub-1',
    slug: 'abc',
    canSign: true,
    waitingFor: null,
    ...over,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe('timeLeftWords', () => {
  it('reads days, hours and under an hour in words', () => {
    expect(timeLeftWords('2026-12-04T12:00:00Z', NOW)).toBe('3 days left');
    expect(timeLeftWords('2026-12-02T12:00:00Z', NOW)).toBe('1 day left');
    expect(timeLeftWords('2026-12-01T17:30:00Z', NOW)).toBe('5 hours left');
    expect(timeLeftWords('2026-12-01T12:20:00Z', NOW)).toBe('less than an hour left');
    expect(timeLeftWords('2026-11-30T12:00:00Z', NOW)).toBe('Expired');
  });
});

describe('Documents to Sign card', () => {
  it('names the request by its title, offers Sign now, and gives time left with the date', () => {
    render(<DashboardEsignPending items={[item()]} />);
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Lease Addendum');
    expect(screen.getByRole('link', { name: 'Sign now' })).toHaveAttribute('href', '/sign/sub-1/abc');
    expect(screen.getByText('Expires Dec 4, 2026, 3 days left')).toBeInTheDocument();
  });

  it('says who must sign first, and offers no link, when it is not their turn', () => {
    render(<DashboardEsignPending items={[item({ canSign: false, slug: null, waitingFor: 'Dana Lee' })]} />);
    expect(screen.getByText('Waiting for Dana Lee to sign first')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Sign now' })).toBeNull();
  });

  it('never offers a link without a slug even when it says canSign', () => {
    render(<DashboardEsignPending items={[item({ slug: null })]} />);
    expect(screen.queryByRole('link', { name: 'Sign now' })).toBeNull();
  });

  it('explains a support session instead of a link', () => {
    render(<DashboardEsignPending items={[item({ slug: null })]} />);
    expect(screen.getByText('Signing is not available during a support session.')).toBeInTheDocument();
  });

  it('does not call a blocked request a support session', () => {
    render(<DashboardEsignPending items={[item({ slug: null, canSign: false, waitingFor: null })]} />);
    expect(screen.queryByText(/support session/)).toBeNull();
    expect(screen.getByText('Waiting for another signer to sign first')).toBeInTheDocument();
  });
});

describe('apartment dashboard mount', () => {
  const metrics = { announcements: [] } as unknown as ApartmentMetrics;
  const props = { metrics, communityId: 1, canWriteAnnouncements: false, canManageResidents: false };

  it('shows the card when something waits', () => {
    render(<ApartmentDashboard {...props} pendingSigners={[item()]} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Documents to Sign' })).toBeInTheDocument();
  });

  it('shows no card when nothing waits, or none is given', () => {
    const { rerender } = render(<ApartmentDashboard {...props} pendingSigners={[]} />);
    expect(screen.queryByText('Documents to Sign')).toBeNull();
    rerender(<ApartmentDashboard {...props} />);
    expect(screen.queryByText('Documents to Sign')).toBeNull();
  });
});
