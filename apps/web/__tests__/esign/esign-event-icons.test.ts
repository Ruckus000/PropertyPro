import { describe, expect, it } from 'vitest';
import { EVENT_ICONS } from '@/components/esign/esign-status-config';

describe('event icons for email outcomes', () => {
  it.each(['invitation_sent', 'invitation_failed', 'notice_sent', 'notice_failed', 'signed_copy_downloaded'])(
    'has its own icon for %s',
    (type) => {
      expect(Object.prototype.hasOwnProperty.call(EVENT_ICONS, type)).toBe(true);
    },
  );

  it('tells a failed send apart from a sent one by icon', () => {
    expect(EVENT_ICONS.invitation_failed).not.toBe(EVENT_ICONS.invitation_sent);
    expect(EVENT_ICONS.notice_failed).not.toBe(EVENT_ICONS.notice_sent);
  });
});

describe('event icons for what a sender can do', () => {
  it.each([
    'code_required',
    'code_not_required',
    'code_sent',
    'code_send_failed',
    'code_failed',
    'code_verified',
    'code_waived',
    'code_waiver_removed',
    'signer_corrected',
    'expiry_changed',
    'link_revealed',
  ])('has its own icon for %s', (type) => {
    expect(Object.prototype.hasOwnProperty.call(EVENT_ICONS, type)).toBe(true);
  });
});
