"use client";

import { useMemo, useState, type FormEvent } from 'react';
import { AlertBanner } from '@propertypro/ui/components/shared/alert-banner';
import {
  Section,
  SectionError,
  SectionFooter,
  SectionHeader,
  SectionRow,
} from '@propertypro/ui/components/shared/section';
import { StatusGlyph } from '@propertypro/ui/components/shared/status-glyph';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import {
  useTransparencySettings,
  useUpdateTransparencySettings,
  type TransparencySettings,
} from '@/hooks/use-transparency';
import { buildCommunityUrl } from '@/lib/utils/community-url';

interface Props {
  communityId: number;
  subdomain: string;
  /**
   * Draw the section's own heading. Off where a page already puts a heading
   * above this section (the website home's Settings tab).
   */
  heading?: boolean;
}

const SECTION_TITLE = 'Compliance transparency page';
const SECTION_DESCRIPTION = 'Control whether your public transparency page is visible.';

/** What a person can act on: the server's own words, never the browser's network text. */
function saveFailureMessage(error: unknown): string {
  return error instanceof Error && !(error instanceof TypeError) && error.message
    ? error.message
    : 'Failed to save transparency settings.';
}

export function TransparencyToggle({ communityId, subdomain, heading = true }: Props) {
  const settingsQuery = useTransparencySettings(communityId);

  const header = heading ? (
    <SectionHeader id="transparency-settings" title={SECTION_TITLE} description={SECTION_DESCRIPTION} />
  ) : null;
  const sectionProps: { 'aria-labelledby'?: string; 'aria-label'?: string } = heading
    ? { 'aria-labelledby': 'transparency-settings' }
    : { 'aria-label': SECTION_TITLE };

  // A failed read is not "off": drawing the switch would let someone save over
  // a setting they never saw.
  if (settingsQuery.isError) {
    return (
      <Section {...sectionProps}>
        {header}
        <SectionError
          message="We couldn’t load the transparency settings."
          onRetry={() => void settingsQuery.refetch()}
        />
      </Section>
    );
  }

  if (settingsQuery.isLoading || !settingsQuery.data) {
    return (
      <Section {...sectionProps} aria-busy="true">
        {header}
        <div className="space-y-3 px-4 py-3">
          <Skeleton className="h-5 w-1/3" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-5 w-1/2" />
        </div>
      </Section>
    );
  }

  // Keyed by community: the form seeds from the query once, so a background or
  // post-save refetch cannot clobber unsaved edits, and a community switch
  // starts clean.
  return (
    <TransparencyForm
      key={communityId}
      communityId={communityId}
      subdomain={subdomain}
      initial={settingsQuery.data}
      header={header}
      sectionProps={sectionProps}
    />
  );
}

function TransparencyForm({
  communityId,
  subdomain,
  initial,
  header,
  sectionProps,
}: {
  communityId: number;
  subdomain: string;
  initial: TransparencySettings;
  header: React.ReactNode;
  sectionProps: { 'aria-labelledby'?: string; 'aria-label'?: string };
}) {
  const [enabled, setEnabled] = useState(initial.enabled);
  const [acknowledgedAt, setAcknowledgedAt] = useState<string | null>(initial.acknowledgedAt);
  const [acknowledged, setAcknowledged] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const transparencyUrl = useMemo(
    () => buildCommunityUrl(subdomain, '/transparency'),
    [subdomain],
  );
  const updateSettings = useUpdateTransparencySettings(communityId);
  const saving = updateSettings.isPending;
  const needsAcknowledgment = enabled && !acknowledgedAt && !acknowledged;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(false);

    updateSettings.mutate(
      { enabled, acknowledged },
      {
        onSuccess: (data) => {
          setEnabled(data.enabled);
          setAcknowledgedAt(data.acknowledgedAt);
          setSuccess(true);
        },
        // The chosen values stay as they are so the save can be tried again.
        onError: (saveError) => setError(saveFailureMessage(saveError)),
      },
    );
  }

  return (
    <Section {...sectionProps}>
      {header}
      <form onSubmit={onSubmit}>
        {error ? (
          <div className="px-4 pt-3">
            <AlertBanner status="danger" title="Couldn’t save" description={error} />
          </div>
        ) : null}
        {success ? (
          <div className="px-4 pt-3">
            <AlertBanner status="success" title="Transparency settings updated." />
          </div>
        ) : null}

        <SectionRow
          inlineControl
          label={<Label htmlFor="transparency-enabled">Enable public transparency page</Label>}
          description={
            <>
              When enabled, your public URL is available at{' '}
              <code className="break-all">{transparencyUrl}</code>.{' '}
              <a
                className="font-medium text-content-link underline"
                href={transparencyUrl}
                rel="noreferrer"
                target="_blank"
              >
                Preview what your transparency page will look like
              </a>
            </>
          }
          control={
            <Switch
              id="transparency-enabled"
              aria-label="Enable compliance transparency page"
              checked={enabled}
              onCheckedChange={setEnabled}
            />
          }
        />

        <SectionRow
          inlineControl
          label={<Label htmlFor="transparency-ack">Acknowledge the page&apos;s scope</Label>}
          description="I understand that this page displays factual data tracked within PropertyPro. It does not constitute legal certification, and tracked items are publicly visible."
          control={
            <Checkbox
              id="transparency-ack"
              aria-label="Acknowledge transparency page scope"
              checked={acknowledged}
              onCheckedChange={(value) => setAcknowledged(value === true)}
            />
          }
        />

        <SectionFooter
          note={
            needsAcknowledgment ? (
              <span className="text-status-danger">
                Check the acknowledgment box before enabling transparency for the first time.
              </span>
            ) : (
              <StatusGlyph
                kind={enabled ? 'done' : 'not-started'}
                label={enabled ? 'Page is live' : 'Page is not publicly visible'}
              />
            )
          }
        >
          <Button disabled={saving || needsAcknowledgment} type="submit">
            {saving ? 'Saving...' : 'Save Settings'}
          </Button>
        </SectionFooter>
      </form>
    </Section>
  );
}
