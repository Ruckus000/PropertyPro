import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApartmentMetricsCards } from '../../src/components/dashboard/apartment-metrics';
import type { ApartmentMetrics } from '../../src/lib/queries/apartment-metrics';

const BASE = {
  firstName: 'Jane',
  communityName: 'Sunset Ridge',
  timezone: 'America/New_York',
  openMaintenanceRequests: 3,
  announcements: [],
};

describe('ApartmentMetricsCards', () => {
  it('renders all four cards when lease metrics are visible (manager)', () => {
    const metrics: ApartmentMetrics = {
      ...BASE,
      leaseMetricsVisible: true,
      occupiedUnits: 2,
      vacantUnits: 0,
      totalUnits: 2,
      occupancyRate: 100,
      leaseExpirations: { within30Days: 1, within60Days: 1, within90Days: 1 },
      totalMonthlyRevenue: 3000,
    };
    const html = renderToStaticMarkup(<ApartmentMetricsCards metrics={metrics} communityId={7} />);
    expect(html).toContain('Occupancy');
    expect(html).toContain('Lease expirations');
    expect(html).toContain('Monthly revenue');
    expect(html).toContain('$3,000');
    // Lease expirations carries its word beside the glyph, never colour alone.
    expect(html).toContain('Action needed');
    expect(html).toContain('Maintenance');
  });

  it('renders only the maintenance card when lease metrics are withheld (resident)', () => {
    const metrics: ApartmentMetrics = {
      ...BASE,
      leaseMetricsVisible: false,
      occupiedUnits: null,
      vacantUnits: null,
      totalUnits: null,
      occupancyRate: null,
      leaseExpirations: null,
      totalMonthlyRevenue: null,
    };
    const html = renderToStaticMarkup(<ApartmentMetricsCards metrics={metrics} communityId={7} />);
    expect(html).not.toContain('Occupancy');
    expect(html).not.toContain('Lease expirations');
    expect(html).not.toContain('Monthly revenue');
    expect(html).toContain('Maintenance');
    expect(html).toContain('open requests');
  });
});

describe('ApartmentMetricsCards: flags and wrapping', () => {
  const MANAGER: ApartmentMetrics = {
    ...BASE,
    leaseMetricsVisible: true,
    occupiedUnits: 7,
    vacantUnits: 3,
    totalUnits: 10,
    occupancyRate: 70,
    leaseExpirations: { within30Days: 0, within60Days: 0, within90Days: 0 },
    totalMonthlyRevenue: 20700,
    openMaintenanceRequests: 6,
  };

  it('writes the word Review beside the figures it flags, and the full revenue', () => {
    const html = renderToStaticMarkup(<ApartmentMetricsCards metrics={MANAGER} communityId={7} />);
    expect(html).toContain('$20,700');
    // Occupancy under 80% with vacancies, and more than five open requests.
    expect(html.match(/Review/g)).toHaveLength(2);
    expect(html).not.toContain('Action needed');
  });

  it('never clips a figure: no truncation or fixed width on the band', () => {
    const html = renderToStaticMarkup(<ApartmentMetricsCards metrics={MANAGER} communityId={7} />);
    expect(html).not.toMatch(/truncate|overflow-hidden|text-ellipsis|whitespace-nowrap/);
  });

  it('links Maintenance to the open requests', () => {
    const html = renderToStaticMarkup(<ApartmentMetricsCards metrics={MANAGER} communityId={7} />);
    expect(html).toContain('/communities/7/operations?tab=requests');
  });
});
