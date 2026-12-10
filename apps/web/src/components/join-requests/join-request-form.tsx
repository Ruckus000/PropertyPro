'use client';

import { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { AlertBanner } from '@/components/shared/alert-banner';
import { Section, SectionFooter, SectionHeader } from '@propertypro/ui/components/shared/section';
import { failureMessage } from '@/lib/api/failure-message';
import { useCreateJoinRequest } from '@/hooks/use-join-requests';

interface JoinRequestFormProps {
  communityId: number;
  communityName: string;
  /**
   * The target community's type, from the community search result. An
   * `apartment` has no unit owners, so the request is tenant-only (the submit
   * route refuses an owner request to one with a 400).
   */
  communityType?: string;
  onDone: () => void;
  onBack: () => void;
}

export function JoinRequestForm({
  communityId,
  communityName,
  communityType,
  onDone,
  onBack,
}: JoinRequestFormProps) {
  const tenantOnly = communityType === 'apartment';
  const [unit, setUnit] = useState('');
  const [residentType, setResidentType] = useState<'owner' | 'tenant'>(
    tenantOnly ? 'tenant' : 'owner',
  );

  const submit = useCreateJoinRequest();
  const unitRef = useRef<HTMLInputElement>(null);

  // Choosing a community swaps the search section for this one; put the cursor
  // where the next thing to do is.
  useEffect(() => {
    unitRef.current?.focus();
  }, []);

  const canSubmit = unit.trim().length > 0 && !submit.isPending;

  const handleSubmit = () => {
    if (!canSubmit) return;
    submit.mutate(
      {
        communityId,
        unitIdentifier: unit.trim(),
        residentType: tenantOnly ? 'tenant' : residentType,
      },
      { onSuccess: onDone },
    );
  };

  return (
    <Section aria-labelledby="join-details-heading">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSubmit();
        }}
      >
      <SectionHeader
        id="join-details-heading"
        title={`Your details for ${communityName}`}
        description="Give your unit so the community's manager can check your request."
      />
      <div className="space-y-4 px-4 py-4">
        {submit.error && (
          <AlertBanner
            status="danger"
            title="Request could not be sent"
            description={failureMessage(
              submit.error,
              "We couldn't send your request. Please try again.",
            )}
          />
        )}

        <div>
          <label htmlFor="unit-identifier" className="mb-2 block text-sm font-medium">
            Unit identifier <span className="text-status-danger" aria-hidden="true">
              *
            </span>
          </label>
          <Input
            id="unit-identifier"
            ref={unitRef}
            required
            aria-required="true"
            placeholder="e.g. Unit 101 or Lot 12"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            maxLength={50}
          />
        </div>

        {tenantOnly ? (
          <div>
            <p className="mb-2 block text-sm font-medium">I am a(n)</p>
            <p className="text-sm">Tenant</p>
            <p className="mt-1 text-sm text-content-secondary">
              Apartment communities accept tenant requests only.
            </p>
          </div>
        ) : (
          <div>
            <label htmlFor="resident-type" className="mb-2 block text-sm font-medium">
              I am a(n) <span className="text-status-danger" aria-hidden="true">
              *
            </span>
            </label>
            <select
              id="resident-type"
              className="flex h-11 w-full rounded-sm border border-edge-control bg-transparent px-3 py-1 text-base focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus md:h-8 md:text-sm"
              value={residentType}
              onChange={(e) => setResidentType(e.target.value as 'owner' | 'tenant')}
            >
              <option value="owner">Owner</option>
              <option value="tenant">Tenant</option>
            </select>
          </div>
        )}
      </div>
      <SectionFooter>
        <Button type="button" variant="outline" onClick={onBack} disabled={submit.isPending}>
          Back
        </Button>
        <Button type="submit" disabled={!canSubmit}>
          {submit.isPending ? 'Sending…' : 'Send request'}
        </Button>
      </SectionFooter>
      </form>
    </Section>
  );
}
