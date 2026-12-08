import * as React from 'react';
import { Settings } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section, SectionHeader } from '@propertypro/ui/components/shared/section';
import type { CommunityType } from '@propertypro/shared';
import { PageHeader } from '@/components/shared/page-header';
import { SettingsMenu } from '@/components/settings/settings-menu';
import { NotificationPreferencesForm } from '@/components/settings/notification-preferences';
import { AccessibilitySettings } from '@/components/settings/accessibility-settings';
import { LazyCommunityProfileCard } from '@/components/settings/community-profile-card-lazy';
import { NoticeConsentCard } from '@/components/settings/notice-consent-card';
import { SupportAccessSettings } from '@/components/settings/SupportAccessSettings';
import {
  LazyAccessSettingsCard,
  LazyEmailFooterCard,
  LazySmsConsentCard,
  LazySnowbirdDigestCard,
} from '@/components/settings/settings-sections-lazy';
import type { SettingsMenuGroup } from '@/lib/settings/settings-menu';

/**
 * The Settings page on the settings template: the section menu beside (or above)
 * one main column, and per section a `Section` whose heading carries the id the
 * menu jumps to. The route's `page.tsx` decides who sees what; this renders it.
 *
 * Everything only some viewers see loads on first view (settings-sections-lazy.tsx):
 * `/settings` sits close to its JS budget, so the file imports no section's code
 * that every viewer does not need. A server component, so nothing here ships
 * script of its own.
 */
export interface SettingsPageProps {
  communityId: number;
  communityType: CommunityType;
  communityName: string;
  menu: SettingsMenuGroup[];
  isAdmin: boolean;
  /** Owners (not tenants) get the electronic-notice consent. */
  showNoticeConsent: boolean;
  showTenantAccess: boolean;
  showSnowbirdDigest: boolean;
  smsAvailable: boolean;
  currentPhone: string | null;
  phoneVerified: boolean;
  reminderVisibility: {
    meetings: boolean;
    personalAssessments: boolean;
    communityAssessments: boolean;
  };
  showInsuranceAlerts: boolean;
}

export function SettingsPage({
  communityId,
  communityType,
  communityName,
  menu,
  isAdmin,
  showNoticeConsent,
  showTenantAccess,
  showSnowbirdDigest,
  smsAvailable,
  currentPhone,
  phoneVerified,
  reminderVisibility,
  showInsuranceAlerts,
}: SettingsPageProps) {
  return (
    <PageLayout
      template="settings"
      header={
        <PageHeader
          title="Settings"
          description="Your preferences, and this community's settings if you manage it."
          icon={<Settings aria-hidden="true" />}
        />
      }
      menu={<SettingsMenu groups={menu} inPage />}
    >
      <Section>
        <SectionHeader
          id="notifications"
          title="Notifications"
          description="Choose which emails you receive and when they should be delivered."
        />
        <NotificationPreferencesForm
          communityId={communityId}
          reminderVisibility={reminderVisibility}
          showInsuranceAlerts={showInsuranceAlerts}
        />
        {/* A rule above each block that follows the form, so its Save reads as the form's own. */}
        {showSnowbirdDigest && (
          <div data-block="community-digest" className="border-t border-edge">
            <LazySnowbirdDigestCard communityId={communityId} canManage={isAdmin} />
          </div>
        )}
        {/* Electronic-notice consent is an owner's statutory choice (§718.112(2)(d), §720.303). */}
        {showNoticeConsent && (
          <div data-block="notice-consent" className="border-t border-edge">
            <NoticeConsentCard communityId={communityId} />
          </div>
        )}
      </Section>

      {smsAvailable && (
        <Section>
          <SectionHeader
            id="sms-alerts"
            title="Text alerts"
            description="Verify your mobile number to receive emergency alerts by text. Message and data rates may apply. Reply STOP to any message to opt out."
          />
          <LazySmsConsentCard
            communityId={communityId}
            currentPhone={currentPhone}
            phoneVerified={phoneVerified}
          />
        </Section>
      )}

      <Section>
        <SectionHeader
          id="display"
          title="Display"
          description="Adjust how PropertyPro looks on this device."
        />
        <AccessibilitySettings />
      </Section>

      {isAdmin && (
        <>
          <Section>
            <SectionHeader
              id="community-profile"
              title="Community profile"
              description="Your community’s name, address and contact details."
            />
            <LazyCommunityProfileCard communityId={communityId} communityType={communityType} />
          </Section>

          <Section>
            <SectionHeader id="email-footer" title="Email footer" />
            <LazyEmailFooterCard communityId={communityId} communityName={communityName} />
          </Section>

          {showTenantAccess && (
            <Section>
              <SectionHeader
                id="tenant-access"
                title="Tenant access"
                description="Choose whether tenants can open inspection reports. Owners always can."
              />
              <LazyAccessSettingsCard communityId={communityId} />
            </Section>
          )}

          <Section>
            <SectionHeader
              id="support-access"
              title="Support access"
              description="Control whether PropertyPro support staff can access this community for troubleshooting."
            />
            <SupportAccessSettings communityId={communityId} />
          </Section>
        </>
      )}
    </PageLayout>
  );
}
