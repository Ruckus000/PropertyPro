'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { SectionError, SectionFooter } from '@propertypro/ui/components/shared/section';
import { useLiveBranding, useSaveLiveBranding } from '@/hooks/use-live-branding';

/** Mirrors `customEmailFooter`'s `.max(500)` in the branding route contract. */
const MAX_LENGTH = 500;

export interface Props {
  communityId: number;
  communityName: string;
}

/**
 * A line of text at the bottom of every email the community sends: office
 * hours, a phone number, a sign-off. Managers only, like the route it saves
 * through. Empty clears it.
 */
export function EmailFooterCard({ communityId, communityName }: Props) {
  const { data, isError, refetch } = useLiveBranding(communityId);
  const save = useSaveLiveBranding(communityId);
  const [draft, setDraft] = React.useState<string | null>(null);

  const stored = data?.customEmailFooter ?? '';
  const value = draft ?? stored;
  const changed = draft !== null && draft !== stored;

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    save.mutate(
      { customEmailFooter: value.trim() },
      {
        onSuccess: () => {
          setDraft(null);
          toast.success(value.trim() ? 'Email footer saved.' : 'Email footer removed.');
        },
      },
    );
  }

  return (
    <>
      {isError && !data ? (
        <SectionError message="We couldn’t load the email footer." onRetry={() => void refetch()} />
      ) : !data ? (
        <div className="px-4 py-3">
          <Skeleton className="h-24 w-full" />
        </div>
      ) : (
        <form onSubmit={handleSubmit}>
          <div className="space-y-2 px-4 py-3">
            <div className="flex items-baseline justify-between gap-2">
              <Label htmlFor="email-footer-text">Footer text</Label>
              <span className="text-sm text-content-tertiary">
                {value.length}/{MAX_LENGTH}
              </span>
            </div>
            <p className="text-sm text-content-secondary">
              Shown at the bottom of every email from {communityName}, such as office hours or a
              phone number.
            </p>
            <Textarea
              id="email-footer-text"
              value={value}
              maxLength={MAX_LENGTH}
              rows={3}
              readOnly={save.isPending}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Office hours: Monday to Friday, 9am to 5pm."
            />
          </div>
          <SectionFooter
            note={
              save.isError ? (
                <span className="text-status-danger">That change didn’t save. Try again.</span>
              ) : (
                'Leave it empty to remove the footer.'
              )
            }
          >
            <Button type="submit" size="sm" disabled={!changed || save.isPending}>
              {save.isPending ? 'Saving…' : 'Save footer'}
            </Button>
          </SectionFooter>
        </form>
      )}
    </>
  );
}
