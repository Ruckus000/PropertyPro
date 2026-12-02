'use client';

import * as React from 'react';
import { Landmark, Pencil, Plus, Trash2 } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section } from '@propertypro/ui/components/shared/section';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { AlertBanner } from '@/components/shared/alert-banner';
import { PageAsOf, useReadAt } from '@/components/layout/page-as-of';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { PropScene } from '@propertypro/ui';
import { StatusBadge } from '@/components/shared/status-badge';
import { useDeleteReserveAsset, useReserveAssets } from '@/hooks/use-reserve-assets';
import {
  RESERVE_ASSET_CARD_DISCLAIMER,
  RESERVE_FUNDING_FIGURES_DISCLAIMER,
  RESERVE_RUL_CAPTION,
  RESERVE_TRANSPARENCY_DISCLAIMER,
} from '@/lib/constants/reserve-disclaimers';
import {
  RESERVE_ASSET_CATEGORY_LABELS,
  type ReserveAssetRecord,
  type ReserveAssetRulBand,
} from './types';
import { ReserveAssetFormDialog } from './reserve-asset-form-dialog';

interface ReserveTransparencySectionProps {
  communityId: number;
  /** Admin-tier viewers get the add/edit/remove affordances. */
  canManage: boolean;
}

/**
 * Map a remaining-useful-life band onto a StatusBadge status + label.
 *
 * The badge conveys the neutral time-remaining FACT only — never a judgment
 * about condition or reserve adequacy. Every band therefore maps to a
 * NON-VALENT StatusBadge key (`neutral`, `open` (info variant), `brand`) so no success/
 * danger/warning color or icon renders an adequacy traffic-light beside the
 * dollar figures. At-a-glance urgency is conveyed by the label text (and by
 * ascending yearsRemaining sort), not by color. Do NOT map any band back onto
 * `compliant` / `overdue` / `due_soon` (valent keys).
 */
export function rulBadge(band: ReserveAssetRulBand, yearsRemaining: number): { status: string; label: string } {
  switch (band) {
    case 'past_life':
      return { status: 'neutral', label: 'Past expected life' };
    case 'urgent':
      return {
        status: 'open',
        label: yearsRemaining === 0 ? 'Due this year' : `${yearsRemaining} yr${yearsRemaining === 1 ? '' : 's'} left`,
      };
    case 'aware':
      return { status: 'brand', label: `${yearsRemaining} yrs left` };
    case 'healthy':
      return { status: 'neutral', label: `${yearsRemaining} yrs left` };
  }
}

/** Render integer cents as USD without pulling in a formatting lib. */
function formatCents(cents: number | null): string | null {
  if (cents === null) return null;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

export function ReserveAssetCard({
  asset,
  communityId,
  canManage,
  onEdit,
}: {
  asset: ReserveAssetRecord;
  communityId: number;
  canManage: boolean;
  onEdit: (asset: ReserveAssetRecord) => void;
}) {
  const deleteAsset = useDeleteReserveAsset(communityId);
  const badge = rulBadge(asset.rulBand, asset.yearsRemaining);
  const replacementCost = formatCents(asset.replacementCostCents);
  const currentReserve = formatCents(asset.currentReserveCents);

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div className="min-w-0 space-y-1">
          <CardTitle className="text-base">{asset.name}</CardTitle>
          <p className="text-sm text-content-tertiary">
            {RESERVE_ASSET_CATEGORY_LABELS[asset.category]} · Installed {asset.yearInstalled} ·{' '}
            {asset.usefulLifeYears}-year expected life
          </p>
        </div>
        <StatusBadge status={badge.status} label={badge.label} subtle className="shrink-0 whitespace-nowrap" />
      </CardHeader>

      <CardContent className="space-y-4">
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div className="flex justify-between gap-2 sm:block">
            <dt className="text-content-tertiary">Expected end of life</dt>
            <dd className="text-content">{asset.endOfLifeYear}</dd>
          </div>
          {replacementCost && (
            <div className="flex justify-between gap-2 sm:block">
              <dt className="text-content-tertiary">Replacement cost</dt>
              <dd className="text-content">{replacementCost}</dd>
            </div>
          )}
          {currentReserve && (
            <div className="flex justify-between gap-2 sm:block">
              <dt className="text-content-tertiary">Currently reserved</dt>
              <dd className="text-content">{currentReserve}</dd>
            </div>
          )}
        </dl>
        <p className="text-xs text-content-tertiary">{RESERVE_RUL_CAPTION}</p>

        {/* Funding-figures hedge sits immediately beneath the entered cost pair
            so no implied shortfall/adequacy inference travels with the two
            dollar figures. */}
        {(replacementCost || currentReserve) && (
          <p className="text-xs text-content-tertiary">{RESERVE_FUNDING_FIGURES_DISCLAIMER}</p>
        )}

        {asset.notes && <p className="text-sm text-content-secondary">{asset.notes}</p>}

        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" onClick={() => onEdit(asset)}>
              <Pencil className="h-4 w-4" aria-hidden="true" />
              Edit
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={deleteAsset.isPending}
              onClick={() => {
                if (
                  window.confirm(
                    'Remove this component from the reserve register? Owners will no longer see it here.',
                  )
                ) {
                  deleteAsset.mutate(asset.id);
                }
              }}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Remove
            </Button>
          </div>
        )}

        {/* Per-card no-assessment hedge travels with the countdown, not just the
            section header. */}
        <p className="text-xs text-content-tertiary">{RESERVE_ASSET_CARD_DISCLAIMER}</p>
      </CardContent>
    </Card>
  );
}


/**
 * Reserve-transparency register page body.
 *
 * Owns the PageLayout (the route's `page.tsx` does the auth and feature gates,
 * then renders this). Owner-first by construction: the transparent register is
 * the primary content for every member, and management controls are additive
 * for admins. Displays FACTUAL DATA ONLY — never an adequacy assessment.
 */
export function ReserveTransparencySection({ communityId, canManage }: ReserveTransparencySectionProps) {
  const { data: assets, dataUpdatedAt, isLoading, isError, refetch } = useReserveAssets({ communityId });
  const readAt = useReadAt({ data: assets, dataUpdatedAt, isError });
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<ReserveAssetRecord | null>(null);

  const openCreate = () => {
    setEditing(null);
    setDialogOpen(true);
  };

  const openEdit = (asset: ReserveAssetRecord) => {
    setEditing(asset);
    setDialogOpen(true);
  };

  const isEmpty = !isLoading && !isError && assets !== undefined && assets.length === 0;

  return (
    <PageLayout
      template="list"
      records="cards"
      header={
        <PageHeader
          title="Reserve Register"
          icon={<Landmark />}
          description="Your association's major components with a remaining-useful-life countdown. This shows the data the association entered — it is not a reserve study or an assessment of whether reserves are adequate."
          actions={
            // While the register is empty its EmptyState owns the one Add Asset.
            canManage && !isEmpty ? (
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Asset
              </Button>
            ) : undefined
          }
        />
      }
    >
      <PageAsOf at={readAt} />
      {/* Cards carry their own borders, so the section draws none. */}
      <Section bare className="space-y-4" aria-label="Reserve Register" aria-busy={isLoading}>
        <p className="max-w-2xl text-sm text-content-tertiary">{RESERVE_TRANSPARENCY_DISCLAIMER}</p>

        {isLoading && (
          <div className="space-y-3" role="status" aria-label="Loading the reserve register">
            <Skeleton className="h-40 w-full" />
          </div>
        )}

        {isError && (
          <AlertBanner
            status="danger"
            title="We couldn't load the reserve register"
            description="Please try again."
            action={
              <Button variant="outline" size="sm" onClick={() => void refetch()}>
                Retry
              </Button>
            }
          />
        )}

        {isEmpty && (
          <Section>
            <div className="p-4">
              <EmptyState
                size="section"
                illustration={<PropScene size="section" prop="coins" />}
                preset={
                  canManage ? 'reserve_transparency_empty_admin' : 'reserve_transparency_empty_resident'
                }
                action={
                  canManage ? (
                    <Button onClick={openCreate} size="sm">
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Add Asset
                    </Button>
                  ) : undefined
                }
              />
            </div>
          </Section>
        )}

        {!isLoading && !isError && assets && assets.length > 0 && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {assets.map((asset) => (
              <ReserveAssetCard
                key={asset.id}
                asset={asset}
                communityId={communityId}
                canManage={canManage}
                onEdit={openEdit}
              />
            ))}
          </div>
        )}
      </Section>

      {canManage && (
        <ReserveAssetFormDialog
          communityId={communityId}
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          editing={editing}
        />
      )}
    </PageLayout>
  );
}
