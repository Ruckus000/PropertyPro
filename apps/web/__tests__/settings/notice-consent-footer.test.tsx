/**
 * The notice-consent footer takes its with-note layout only when there is a
 * note to show: an element that renders nothing still counts as a note and
 * would leave an empty span and a gap above the button on phones.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const h = vi.hoisted(() => ({ isError: false }));

vi.mock('@/hooks/use-notice-consent', () => ({
  useNoticeConsent: () => ({
    data: { consented: false, givenAt: null, version: null, email: null, currentEmail: 'owner@example.com' },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useSetNoticeConsent: () => ({ mutate: vi.fn(), isPending: false, isError: h.isError }),
}));

import { NoticeConsentCard } from '@/components/settings/notice-consent-card';

afterEach(() => {
  cleanup();
  h.isError = false;
});

const footer = () => screen.getByRole('button', { name: 'Give consent' }).parentElement!.parentElement!;

describe('NoticeConsentCard footer', () => {
  it('has no note span when nothing failed', () => {
    render(<NoticeConsentCard communityId={3} />);
    expect(footer().querySelector('span.min-w-0')).toBeNull();
    expect(footer().className).not.toContain('flex-col');
  });

  it('shows the failure note in the footer when the save failed', () => {
    h.isError = true;
    render(<NoticeConsentCard communityId={3} />);
    expect(footer().querySelector('span.min-w-0')).not.toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent("We couldn't save that");
  });
});
