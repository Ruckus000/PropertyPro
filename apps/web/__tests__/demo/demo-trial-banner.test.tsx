import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DemoTrialBanner, type DemoTrialBannerProps } from '@/components/demo/DemoTrialBanner';

const DAY = 86400000;

function props(overrides: Partial<DemoTrialBannerProps> = {}): DemoTrialBannerProps {
  return {
    isDemoMode: true,
    currentRole: 'resident',
    slug: 'demo-acme-a1b2c3',
    status: 'active_trial',
    trialEndsAt: new Date(Date.now() + 14 * DAY),
    demoExpiresAt: new Date(Date.now() + 21 * DAY),
    communityType: 'condo_718',
    ...overrides,
  };
}

describe('DemoTrialBanner upgrade link', () => {
  it('offers Upgrade on a prospect demo in its trial', () => {
    render(<DemoTrialBanner {...props()} />);
    expect(screen.getByRole('link', { name: 'Upgrade' })).toHaveAttribute(
      'href',
      '/demo/demo-acme-a1b2c3/upgrade',
    );
  });

  it('offers no Upgrade on a testing demo, which can never convert', () => {
    render(<DemoTrialBanner {...props({ isTestingDemo: true })} />);
    expect(screen.queryByRole('link', { name: 'Upgrade' })).toBeNull();
    // The rest of the banner still renders.
    expect(screen.getByText('14 days left')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Switch to Board Member' })).toBeInTheDocument();
  });

  it('offers Subscribe Now on a prospect demo in its grace period', () => {
    render(<DemoTrialBanner {...props({ status: 'grace_period' })} />);
    expect(screen.getByRole('link', { name: 'Subscribe Now' })).toBeInTheDocument();
  });

  it('offers no Subscribe Now on a testing demo in its grace period', () => {
    render(<DemoTrialBanner {...props({ status: 'grace_period', isTestingDemo: true })} />);
    expect(screen.queryByRole('link', { name: 'Subscribe Now' })).toBeNull();
    expect(screen.getByText('Limited access — some features disabled')).toBeInTheDocument();
  });
});
