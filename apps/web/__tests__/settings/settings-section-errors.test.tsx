/**
 * Every Settings section whose data can fail to load says so with a
 * `SectionError` and a "Try again" that refetches. It never draws a control in
 * a state that looks saved (a default switch, an empty box): a failed read is
 * not an "off".
 */
import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const h = vi.hoisted(() => ({
  prefs: vi.fn(),
  snowbird: vi.fn(),
  consent: vi.fn(),
  access: vi.fn(),
  support: vi.fn(),
  branding: vi.fn(),
  profile: vi.fn(),
  idle: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false, isError: false }),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/hooks/use-notification-preferences', () => ({
  useNotificationPreferences: () => h.prefs(),
  useUpdateNotificationPreferences: () => h.idle(),
}));
vi.mock('@/hooks/use-snowbird-digest', () => ({
  useSnowbirdDigest: () => h.snowbird(),
  useSetSnowbirdCadence: () => h.idle(),
  useSetSnowbirdCommunityEnabled: () => h.idle(),
}));
vi.mock('@/hooks/use-notice-consent', () => ({
  useNoticeConsent: () => h.consent(),
  useSetNoticeConsent: () => h.idle(),
}));
vi.mock('@/hooks/use-access-settings', () => ({
  useAccessSettings: () => h.access(),
  useUpdateAccessSettings: () => h.idle(),
}));
vi.mock('@/hooks/use-support-access', () => ({
  useSupportAccess: () => h.support(),
  useToggleSupportAccess: () => h.idle(),
}));
vi.mock('@/hooks/use-live-branding', () => ({
  useLiveBranding: () => h.branding(),
  useSaveLiveBranding: () => h.idle(),
}));
vi.mock('@/hooks/use-community-profile', () => ({
  useCommunityProfile: () => h.profile(),
  useUpdateCommunityProfile: () => h.idle(),
}));
vi.mock('@/hooks/use-community-unit-count', () => ({ useUpdateCommunityUnitCount: () => h.idle() }));
vi.mock('@/hooks/use-phone-verification', () => ({
  useSendPhoneVerification: () => h.idle(),
  useConfirmPhoneVerification: () => h.idle(),
  useSetSmsConsent: () => h.idle(),
}));

import { NotificationPreferencesForm } from '@/components/settings/notification-preferences';
import { SnowbirdDigestCard } from '@/components/settings/snowbird-digest-card';
import { NoticeConsentCard } from '@/components/settings/notice-consent-card';
import { AccessSettingsCard } from '@/components/settings/access-settings-card';
import { SupportAccessSettings } from '@/components/settings/SupportAccessSettings';
import { EmailFooterCard } from '@/components/settings/email-footer-card';
import { CommunityProfileCard } from '@/components/settings/community-profile-card';
import { SmsConsentCard } from '@/components/settings/sms-consent-card';

const refetch = vi.fn();
const failed = { data: undefined, isLoading: false, isError: true, error: new Error('boom'), refetch };

const CASES: Array<{ name: string; arrange: () => void; ui: React.ReactElement }> = [
  {
    name: 'notification preferences',
    arrange: () => h.prefs.mockReturnValue(failed),
    ui: (
      <NotificationPreferencesForm
        communityId={3}
        reminderVisibility={{ meetings: true, personalAssessments: false, communityAssessments: false }}
      />
    ),
  },
  {
    name: 'text alerts',
    arrange: () => h.prefs.mockReturnValue(failed),
    ui: <SmsConsentCard communityId={3} currentPhone={null} phoneVerified={false} />,
  },
  {
    name: 'community digest',
    arrange: () => h.snowbird.mockReturnValue(failed),
    ui: <SnowbirdDigestCard communityId={3} canManage />,
  },
  {
    name: 'notice consent',
    arrange: () => h.consent.mockReturnValue(failed),
    ui: <NoticeConsentCard communityId={3} />,
  },
  {
    name: 'tenant access',
    arrange: () => h.access.mockReturnValue(failed),
    ui: <AccessSettingsCard communityId={3} />,
  },
  {
    name: 'support access',
    arrange: () => h.support.mockReturnValue(failed),
    ui: <SupportAccessSettings communityId={3} />,
  },
  {
    name: 'email footer',
    arrange: () => h.branding.mockReturnValue(failed),
    ui: <EmailFooterCard communityId={3} communityName="Sunset Condos" />,
  },
  {
    name: 'community profile',
    arrange: () => h.profile.mockReturnValue(failed),
    ui: <CommunityProfileCard communityId={3} communityType="condo_718" />,
  },
];

describe('Settings sections: a failed read', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  for (const c of CASES) {
    it(`${c.name}: shows an error with Try again, and no control`, () => {
      c.arrange();
      render(c.ui);

      const alert = screen.getByRole('alert');
      expect(alert.textContent).toMatch(/Error:/);
      expect(screen.queryByRole('switch')).toBeNull();
      expect(screen.queryByRole('checkbox')).toBeNull();
      expect(screen.queryByRole('textbox')).toBeNull();
      expect(screen.queryByRole('combobox')).toBeNull();
      expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(refetch).toHaveBeenCalledTimes(1);
    });
  }
});

describe('Text alerts card: idle with no data', () => {
  it('draws nothing (neither a skeleton forever nor a form)', () => {
    h.prefs.mockReturnValue({ data: undefined, isLoading: false, isError: false, refetch });
    const { container } = render(<SmsConsentCard communityId={3} currentPhone={null} phoneVerified={false} />);
    expect(container.innerHTML).toBe('');
  });
});
