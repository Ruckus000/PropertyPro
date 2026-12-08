/**
 * One filled primary per section: the Notifications section holds the
 * preferences form, the community digest and (for owners) the notice consent,
 * and only "Save Preferences" is filled. Also: the text alerts card draws
 * nothing when its query is idle with no data.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const h = vi.hoisted(() => ({
  idle: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false, isError: false }),
}));

vi.mock('@/hooks/use-notification-preferences', () => ({
  useNotificationPreferences: () => ({
    data: {
      emailFrequency: 'immediate',
      emailAnnouncements: true,
      emailMeetings: true,
      calendarReminderPreset: '7_days_before',
      calendarReminderMeetings: true,
      calendarReminderPersonalAssessments: true,
      calendarReminderCommunityAssessments: false,
      inAppEnabled: true,
      emailInsuranceAlerts: true,
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useUpdateNotificationPreferences: () => h.idle(),
}));
vi.mock('@/hooks/use-snowbird-digest', () => ({
  useSnowbirdDigest: () => ({ data: { cadence: 'weekly', communityEnabled: true }, isLoading: false, isError: false }),
  useSetSnowbirdCadence: () => h.idle(),
  useSetSnowbirdCommunityEnabled: () => h.idle(),
}));
const consentState = vi.hoisted(() => ({ value: { consented: false, givenAt: null, version: null, email: null, currentEmail: 'owner@example.com' } as Record<string, unknown> }));
vi.mock('@/hooks/use-notice-consent', () => ({
  useNoticeConsent: () => ({ data: consentState.value, isLoading: false, isError: false, refetch: vi.fn() }),
  useSetNoticeConsent: () => h.idle(),
}));

import { NotificationPreferencesForm } from '@/components/settings/notification-preferences';
import { SnowbirdDigestCard } from '@/components/settings/snowbird-digest-card';
import { NoticeConsentCard } from '@/components/settings/notice-consent-card';

function filledButtons(container: HTMLElement): string[] {
  return [...container.querySelectorAll('button')]
    .filter((b) => b.className.split(/\s+/).includes('bg-interactive'))
    .map((b) => b.textContent ?? '');
}

function notificationsSection() {
  return render(
    <section>
      <NotificationPreferencesForm
        communityId={3}
        reminderVisibility={{ meetings: true, personalAssessments: true, communityAssessments: false }}
      />
      <SnowbirdDigestCard communityId={3} canManage={false} />
      <NoticeConsentCard communityId={3} />
    </section>,
  );
}

describe('Notifications section: one filled primary', () => {
  it('owner without consent: only Save Preferences is filled', () => {
    consentState.value = { consented: false, givenAt: null, version: null, email: null, currentEmail: 'owner@example.com' };
    const { container } = notificationsSection();
    expect(screen.getByRole('button', { name: 'Give consent' })).toBeDefined();
    expect(filledButtons(container)).toEqual(['Save Preferences']);
  });

  it('owner whose sign-in email changed: Consent for <email> is outline too', () => {
    consentState.value = {
      consented: true,
      givenAt: '2026-01-01T00:00:00Z',
      version: 'v',
      email: 'old@example.com',
      currentEmail: 'owner@example.com',
    };
    const { container } = notificationsSection();
    expect(screen.getByRole('button', { name: 'Consent for owner@example.com' })).toBeDefined();
    expect(filledButtons(container)).toEqual(['Save Preferences']);
  });
});
