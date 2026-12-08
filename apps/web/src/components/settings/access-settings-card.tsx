'use client';

import * as React from 'react';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import { SectionError, SectionRow } from '@propertypro/ui/components/shared/section';
import { useAccessSettings, useUpdateAccessSettings } from '@/hooks/use-access-settings';

export interface Props {
  communityId: number;
}

/**
 * Whether tenants can open Inspection Reports. Condo and HOA only. The page's
 * "Tenant access" section supplies the title and description.
 */
export function AccessSettingsCard({ communityId }: Props) {
  const { data, isLoading, isError, refetch } = useAccessSettings(communityId);
  const update = useUpdateAccessSettings(communityId);

  return (
    <>
      {isError && !data ? (
        <SectionError message="We couldn’t load this setting." onRetry={() => void refetch()} />
      ) : isLoading || !data ? (
        <div className="px-4 py-3">
          <Skeleton className="h-12 w-full" />
        </div>
      ) : (
        <SectionRow
          inlineControl
          label={
            <Label htmlFor="tenants-inspection-reports" className="text-base">
              Tenants can view inspection reports
            </Label>
          }
          description={
            <>
              Includes milestone inspections and the structural integrity reserve study (SIRS).
              Florida law reserves these records for owners; turn on only if your association has
              decided to share them.
            </>
          }
          control={
            <Switch
              id="tenants-inspection-reports"
              checked={data.tenantsCanViewInspectionReports}
              disabled={update.isPending}
              onCheckedChange={(v) => update.mutate({ tenantsCanViewInspectionReports: v })}
            />
          }
        >
          {update.isError && <p className="text-sm text-status-danger">That change didn’t save. Try again.</p>}
        </SectionRow>
      )}
    </>
  );
}
