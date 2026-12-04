// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';

const useOverviewMock = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/use-overview', () => ({ useOverview: useOverviewMock }));
vi.mock('@/components/shared/page-header', () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

import { OverviewClient } from '@/app/(authenticated)/dashboard/overview/overview-client';

const PAYLOAD = {
  cards: [
    { communityId: 1, communityName: 'Sunset Condos', communitySlug: 'sunset-condos', communityType: 'condo_718', complianceScore: 95, urgentItemCount: 2, criticalItemCount: 1 },
    { communityId: 2, communityName: 'Palm Shores HOA', communitySlug: 'palm-shores-hoa', communityType: 'hoa_720', complianceScore: 50, urgentItemCount: 0, criticalItemCount: 0 },
    { communityId: 3, communityName: 'Ridge', communitySlug: 'ridge', communityType: 'apartment', complianceScore: null, urgentItemCount: 0, criticalItemCount: 0 },
  ],
  activity: [
    { id: 'a1', communityId: 1, communityName: 'Sunset Condos', communitySlug: 'sunset-condos', type: 'announcement', title: 'Pool closed', occurredAt: '2026-11-02T15:00:00.000Z', link: '/x' },
  ],
  events: [
    { id: 'e1', communityId: 2, communityName: 'Palm Shores HOA', communitySlug: 'palm-shores-hoa', type: 'meeting', title: 'Board meeting', scheduledFor: '2026-11-10T23:00:00.000Z', link: '/y' },
  ],
};

beforeEach(() => useOverviewMock.mockReset());

describe('OverviewClient', () => {
  it('a failed load keeps the Overview title and Try again calls refetch', () => {
    const refetch = vi.fn();
    useOverviewMock.mockReturnValue({ data: undefined, isLoading: false, isError: true, error: new Error('x'), refetch });
    render(<OverviewClient />);
    expect(screen.getByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('loading keeps the title', () => {
    useOverviewMock.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() });
    render(<OverviewClient />);
    expect(screen.getByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();
  });

  it('renders one row per community, titled as a link to its dashboard, with score word and counts', () => {
    useOverviewMock.mockReturnValue({ data: PAYLOAD, isLoading: false, isError: false, refetch: vi.fn() });
    render(<OverviewClient />);
    const section = screen.getByRole('region', { name: 'Communities' });
    const rows = within(section).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    const link = within(rows[0]!).getByRole('link', { name: 'Sunset Condos' });
    expect(link.getAttribute('href')).toContain('sunset-condos');
    expect(link.className).toContain('text-content');
    expect(within(rows[0]!).getByText('95% compliant · Condo (§718) · 1 critical · 2 urgent')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('50% compliant · HOA (§720)')).toBeInTheDocument();
    // No score: the type alone, no invented status.
    expect(within(rows[2]!).getByText('Apartment')).toBeInTheDocument();
    expect(within(rows[2]!).queryByText(/scored|compliant/)).toBeNull();
  });

  it('renders activity and upcoming events as sections', () => {
    useOverviewMock.mockReturnValue({ data: PAYLOAD, isLoading: false, isError: false, refetch: vi.fn() });
    render(<OverviewClient />);
    expect(within(screen.getByRole('region', { name: 'Recent activity' })).getByText('Pool closed')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Upcoming' })).getByText('Board meeting')).toBeInTheDocument();
  });

  it('empty activity and events say so without a card', () => {
    useOverviewMock.mockReturnValue({ data: { ...PAYLOAD, activity: [], events: [] }, isLoading: false, isError: false, refetch: vi.fn() });
    render(<OverviewClient />);
    expect(screen.getByText('No recent activity')).toBeInTheDocument();
    expect(screen.getByText('No upcoming events')).toBeInTheDocument();
  });
});
