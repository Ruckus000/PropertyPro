'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  hasBoardDesignation,
  isBoardPresident,
  ADMIN_TIER_DB_ROLES,
  COMMUNITY_TYPE_DISPLAY_NAMES,
  type BoardDesignation,
} from '@propertypro/shared';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section, SectionHeader, SectionRow } from '@propertypro/ui/components/shared/section';
import { StatusGlyph } from '@propertypro/ui/components/shared/status-glyph';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { useBootstrapOnboardingChecklist } from '@/hooks/use-onboarding-checklist';
import { operationsTabHref } from '@/lib/operations/routes';

// ─── Data ─────────────────────────────────────────────────────

export interface CommunityData {
  name: string;
  city: string | null;
  state: string | null;
  communityType: 'condo_718' | 'hoa_720' | 'apartment';
}

export interface AnnouncementData {
  id: number;
  title: string;
  publishedAt: string;
}

export interface ComplianceData {
  score: number;
  totalItems: number;
  satisfiedItems: number;
}

export interface UnitData {
  unitNumber: string;
  building: string | null;
  floor: number | null;
}

// ─── Props ────────────────────────────────────────────────────

export interface WelcomeScreenProps {
  firstName: string;
  /** The v3 DB role — a `CommunityRole`, so only 'resident', 'property_manager' or 'root_manager'. */
  role: string;
  /** Nullable board designation — the source of truth for the board distinction. */
  designation: BoardDesignation | null;
  /** Whether the member owns a unit (only meaningful for residents). */
  isUnitOwner: boolean;
  communityId: number;
  /** The community's IANA time zone; dates are drawn in it. */
  timeZone: string;
  community: CommunityData;
  announcement: AnnouncementData | null;
  compliance: ComplianceData;
  unit: UnitData | null;
  /** Whether the viewer may read compliance; when false the compliance row is not drawn at all. */
  canReadCompliance: boolean;
  logoUrl: string | null;
  /** Pre-resolved by the server component — avoids importing the server-only checklist service. */
  checklistDisplayItems: Array<{ key: string; displayText: string }>;
}

// ─── Role display helpers ─────────────────────────────────────

/**
 * True for any manager-tier or PM-scope v3 role. The legacy cam/site_manager
 * distinction required a presetKey; role-v3 (Phase 3.3) collapses both into the
 * single "Property Manager" label — onboarding-only, no permission change.
 *
 * legacy-roles:exempt — describes the retired distinction, not current behaviour.
 */
function isManagerTier(role: string): boolean {
  return (ADMIN_TIER_DB_ROLES as readonly string[]).includes(role);
}

function getRoleGreeting(
  role: string,
  designation: BoardDesignation | null,
  isUnitOwner: boolean,
): string {
  if (isBoardPresident(designation)) return 'Board President';
  if (hasBoardDesignation(designation)) return 'Board Member';
  if (isManagerTier(role)) return 'Property Manager';
  if (role === 'resident') return isUnitOwner ? 'Owner' : 'Tenant';
  return 'Member';
}

function getRoleSubtext(
  role: string,
  designation: BoardDesignation | null,
  isUnitOwner: boolean,
): string {
  // The description already names the community ("<Role> at <community>."), so this
  // sentence does not repeat it.
  if (hasBoardDesignation(designation)) return 'Here is a snapshot to get you started.';
  if (isManagerTier(role)) return 'Here is an overview of the community.';
  if (role === 'resident' && isUnitOwner) return 'Here is what is happening in your community.';
  if (role === 'resident') return 'Here are some helpful resources for living here.';
  return 'Here is your community at a glance.';
}

/** Determines which card set to render based on the v3 role + designation. */
function getCardCategory(
  role: string,
  designation: BoardDesignation | null,
  isUnitOwner: boolean,
): 'owner' | 'board' | 'tenant' {
  if (hasBoardDesignation(designation) || isManagerTier(role)) return 'board';
  if (role === 'resident') return isUnitOwner ? 'owner' : 'tenant';
  return 'owner';
}

// ─── Rows ─────────────────────────────────────────────────────

const TEXT_LINK =
  'inline-flex min-h-11 items-center text-sm font-medium text-interactive hover:underline md:min-h-0';

/**
 * "Dec 10" in the community's zone, with the year when it is not this year there.
 * An unparseable stamp draws nothing rather than "Invalid Date".
 */
function shortDate(stamp: string, timeZone: string): string {
  const date = new Date(stamp);
  if (Number.isNaN(date.getTime())) return '';
  const format = (zone: string) => {
    const yearIn = (d: Date) => d.toLocaleDateString('en-US', { timeZone: zone, year: 'numeric' });
    const sameYear = yearIn(date) === yearIn(new Date());
    return date.toLocaleDateString('en-US', {
      timeZone: zone,
      month: 'short',
      day: 'numeric',
      ...(sameYear ? {} : { year: 'numeric' }),
    });
  };
  try {
    return format(timeZone);
  } catch {
    // An invalid zone throws a RangeError. Fall back to the column's default zone, not the
    // runtime's, so the server and the browser still print the same day.
    return format('America/New_York');
  }
}

function ComplianceRow({ communityId, compliance }: { communityId: number; compliance: ComplianceData }) {
  const set = compliance.totalItems > 0;
  return (
    <SectionRow
      label="Compliance"
      description={
        set
          ? `${compliance.score}% · ${compliance.satisfiedItems} of ${compliance.totalItems} items satisfied`
          : 'Not set up yet'
      }
      control={
        set ? (
          <Link href={`/communities/${communityId}/compliance`} className={TEXT_LINK}>
            Review compliance
          </Link>
        ) : undefined
      }
    />
  );
}

function AnnouncementRow({
  communityId,
  announcement,
  timeZone,
}: {
  communityId: number;
  timeZone: string;
  announcement: AnnouncementData | null;
}) {
  const posted = announcement ? shortDate(announcement.publishedAt, timeZone) : '';
  return (
    <SectionRow
      label="Latest announcement"
      description={
        announcement ? (
          <>
            <span className="block text-content">{announcement.title}</span>
            {posted ? <span className="block">Posted {posted}</span> : null}
          </>
        ) : (
          'No announcements yet'
        )
      }
      control={
        announcement ? (
          <Link href={`/announcements?communityId=${communityId}`} className={TEXT_LINK}>
            View announcements
          </Link>
        ) : undefined
      }
    />
  );
}

function unitLine(unit: UnitData | null): string {
  if (!unit) return 'Your unit will show here once it is assigned';
  return [
    `Unit ${unit.unitNumber}`,
    unit.building ? `Building ${unit.building}` : null,
    unit.floor != null ? `Floor ${unit.floor}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

// ─── Component ────────────────────────────────────────────────

export function WelcomeScreen({
  firstName,
  role,
  designation,
  isUnitOwner,
  communityId,
  timeZone,
  community,
  announcement,
  compliance,
  unit,
  canReadCompliance,
  logoUrl,
  checklistDisplayItems,
}: WelcomeScreenProps) {
  const router = useRouter();
  const [isNavigating, setIsNavigating] = useState(false);
  const bootstrapChecklist = useBootstrapOnboardingChecklist();

  const roleLabel = getRoleGreeting(role, designation, isUnitOwner);
  const subtext = getRoleSubtext(role, designation, isUnitOwner);
  const cardCategory = getCardCategory(role, designation, isUnitOwner);
  const typeWord =
    (COMMUNITY_TYPE_DISPLAY_NAMES as Record<string, string>)[community.communityType] ??
    community.communityType;
  const place = [community.city, community.state].filter(Boolean).join(', ');

  async function handleGoToDashboard() {
    setIsNavigating(true);
    try {
      // Bootstrap checklist items via the onboarding-checklist hook.
      await bootstrapChecklist.mutateAsync(communityId);
    } catch {
      // Non-blocking: checklist bootstrap failure should not prevent navigation
    }
    router.push(`/dashboard?communityId=${communityId}`);
  }

  return (
    <PageLayout
      template="focus"
      header={
        <PageHeader
          title={`Welcome, ${firstName}`}
          description={`${roleLabel} at ${community.name}. ${subtext}`}
          icon={
            logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <span className="flex size-full items-center justify-center rounded-md bg-surface-card p-1">
                <img src={logoUrl} alt="" className="size-full object-contain" />
              </span>
            ) : undefined
          }
        />
      }
    >
      <Section>
        <SectionHeader title="Your community" />
        {cardCategory === 'owner' && (
          <>
            <SectionRow
              label="Community"
              description={[community.name, typeWord, place].filter(Boolean).join(' · ')}
            />
            <AnnouncementRow communityId={communityId} announcement={announcement} timeZone={timeZone} />
            {canReadCompliance && <ComplianceRow communityId={communityId} compliance={compliance} />}
          </>
        )}
        {cardCategory === 'board' && (
          <>
            {canReadCompliance && <ComplianceRow communityId={communityId} compliance={compliance} />}
            <AnnouncementRow communityId={communityId} announcement={announcement} timeZone={timeZone} />
          </>
        )}
        {cardCategory === 'tenant' && (
          <>
            <SectionRow label="Your unit" description={unitLine(unit)} />
            <SectionRow
              label="Documents"
              control={
                <Link href={`/communities/${communityId}/documents`} className={TEXT_LINK}>
                  Browse documents
                </Link>
              }
            />
            <SectionRow
              label="Maintenance"
              control={
                <Link href={operationsTabHref(communityId, 'requests')} className={TEXT_LINK}>
                  Submit a request
                </Link>
              }
            />
          </>
        )}
      </Section>

      {checklistDisplayItems.length > 0 && (
        <Section>
          <SectionHeader title="A few things to explore" />
          {checklistDisplayItems.map((item) => (
            <SectionRow
              key={item.key}
              label={
                <span className="flex items-center gap-2">
                  <StatusGlyph kind="not-started" label="Not started" hideLabel />
                  <span>{item.displayText}</span>
                </span>
              }
            />
          ))}
        </Section>
      )}

      <div className="flex justify-end">
        <Button type="button" onClick={handleGoToDashboard} loading={isNavigating}>
          {isNavigating ? 'Setting up your dashboard…' : 'Go to your dashboard'}
        </Button>
      </div>
    </PageLayout>
  );
}
