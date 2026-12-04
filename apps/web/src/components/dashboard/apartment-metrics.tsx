/**
 * Apartment key figures — P2-36
 *
 * The band across the top of the apartment dashboard: occupancy, lease
 * expirations, monthly revenue and maintenance for managers, maintenance alone
 * for everyone else (occupancy, lease expirations and revenue are never computed
 * for them, see loadApartmentMetrics).
 *
 * Each figure is a `KeyFigure`, which wraps its own words, so no figure or its
 * status is clipped at a narrow width. A figure that is flagged carries a
 * `StatusGlyph` with its word, never colour alone.
 */
import Link from 'next/link';
import { KeyFigureBand, type KeyFigure } from '@propertypro/ui/components/shared/key-figure-band';
import { StatusGlyph } from '@propertypro/ui/components/shared/status-glyph';
import type { ApartmentMetrics } from '@/lib/queries/apartment-metrics';
import { operationsHubHref } from '@/lib/operations/routes';

interface ApartmentMetricsProps {
  metrics: ApartmentMetrics;
  communityId: number;
}

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function apartmentFigures(metrics: ApartmentMetrics, communityId: number): KeyFigure[] {
  const maintenance: KeyFigure = {
    label: 'Maintenance',
    value: metrics.openMaintenanceRequests,
    meta: 'open requests',
    href: operationsHubHref(communityId, 'requests'),
    ...(metrics.openMaintenanceRequests > 5
      ? { status: <StatusGlyph kind="attention" label="Review" /> }
      : {}),
  };

  // Lease-derived metrics are withheld server-side for non-managers
  // (see loadApartmentMetrics); this branch only reflects that.
  if (!metrics.leaseMetricsVisible) return [maintenance];

  const { within30Days, within60Days, within90Days } = metrics.leaseExpirations;

  return [
    {
      label: 'Occupancy',
      value: `${metrics.occupancyRate}%`,
      meta: `${metrics.occupiedUnits} occupied, ${metrics.vacantUnits} vacant of ${metrics.totalUnits} units`,
      ...(metrics.vacantUnits > 0 && metrics.occupancyRate < 80
        ? { status: <StatusGlyph kind="attention" label="Review" /> }
        : {}),
    },
    {
      label: 'Lease expirations',
      value: within30Days,
      meta: `expiring within 30 days. In 60 days: ${within60Days}. In 90 days: ${within90Days}`,
      ...(within30Days > 0 ? { status: <StatusGlyph kind="overdue" label="Action needed" /> } : {}),
    },
    {
      label: 'Monthly revenue',
      value: formatCurrency(metrics.totalMonthlyRevenue),
      meta: 'from active leases',
    },
    maintenance,
  ];
}

export function ApartmentMetricsCards({ metrics, communityId }: ApartmentMetricsProps) {
  return <KeyFigureBand figures={apartmentFigures(metrics, communityId)} linkComponent={Link} />;
}
