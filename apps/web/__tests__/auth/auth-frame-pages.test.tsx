import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const { brandingMock, reloadSpy } = vi.hoisted(() => ({
  brandingMock: vi.fn(),
  reloadSpy: vi.fn(),
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/auth/resolve-auth-page-branding', () => ({ resolveAuthPageBranding: brandingMock }));
vi.mock('@/components/auth/forgot-password-form', () => ({ ForgotPasswordForm: () => <form /> }));
vi.mock('@/components/auth/reset-password-form', () => ({ ResetPasswordForm: () => <form /> }));
vi.mock('@/components/auth/set-password-form', () => ({
  SetPasswordForm: () => <form />,
  ExistingAccountSignIn: () => <div />,
}));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));
vi.mock('@/lib/services/invitations-service', () => ({
  getNoticeConsentInviteContext: vi.fn().mockResolvedValue(null),
  inviteeHasAccount: vi.fn().mockResolvedValue(false),
}));
vi.mock('@/lib/auth/actions', () => ({ requestPasswordReset: vi.fn(), updatePasswordAction: vi.fn() }));

import ForgotPasswordPage from '../../src/app/auth/forgot-password/page';
import ResetPasswordPage from '../../src/app/auth/reset-password/page';
import VerifyEmailPage from '../../src/app/auth/verify-email/page';
import AcceptInvitePage from '../../src/app/auth/accept-invite/page';
import { CheckoutMissingSession } from '../../src/components/signup/checkout-missing-session';
import { AuthError } from '../../src/components/auth/auth-frame';
import { CheckAgainButton } from '../../src/components/auth/check-again-button';

const plain = { communityName: null, logoUrl: null, cssVars: {}, hasTenantContext: false };

function expectFrame(html: string) {
  expect(html).toMatch(/<main[^>]*>/);
  expect((html.match(/<main/g) ?? []).length).toBe(1);
  expect(html).toMatch(/<h1[^>]*font-display[^>]*>/);
  expect(html).toContain('href="/legal/terms"');
  expect(html).toContain('href="/legal/privacy"');
}

describe('auth frame pages', () => {
  beforeEach(() => brandingMock.mockResolvedValue(plain));

  it('forgot-password', async () => {
    expectFrame(renderToStaticMarkup(await ForgotPasswordPage()));
  });
  it('reset-password', async () => {
    expectFrame(renderToStaticMarkup(await ResetPasswordPage()));
  });
  it('verify-email has no card and a Check again button', async () => {
    const html = renderToStaticMarkup(await VerifyEmailPage({ searchParams: Promise.resolve({}) }));
    expectFrame(html);
    expect(html).not.toContain('bg-surface-card');
    expect(html).toContain('Check again');
    expect(html).not.toContain('refresh this page');
  });
  it('accept-invite invalid branch has a main and an h1', async () => {
    const html = renderToStaticMarkup(
      await AcceptInvitePage({ searchParams: Promise.resolve({}) }),
    );
    expectFrame(html);
    expect(html).toContain('Invalid invitation link');
    expect(html).toContain('Link not valid');
  });
  it('accept-invite valid branch is framed', async () => {
    expectFrame(
      renderToStaticMarkup(
        await AcceptInvitePage({ searchParams: Promise.resolve({ token: 't', communityId: '1' }) }),
      ),
    );
  });
  it('shows the community logo and name as the wordmark', async () => {
    brandingMock.mockResolvedValue({ ...plain, communityName: 'Sunset Condos', logoUrl: 'https://x/logo.png' });
    const html = renderToStaticMarkup(await ForgotPasswordPage());
    expect(html).toContain('https://x/logo.png');
    expect(html).toContain('Sunset Condos');
    expect(html).not.toContain('PropertyPro</span>');
  });
  it('checkout-missing keeps its heading and link', () => {
    const html = renderToStaticMarkup(<CheckoutMissingSession />);
    expectFrame(html);
    expect(html).toMatch(/<h1[^>]*>Let&#x27;s restart checkout<\/h1>/);
    expect(html).toMatch(/href="\/signup"[^>]*>←? ?Back to sign up|Back to sign up/);
  });
});

describe('errors carry an icon and a word', () => {
  it('AuthError', () => {
    const html = renderToStaticMarkup(<AuthError>Nope</AuthError>);
    expect(html).toContain('role="alert"');
    expect(html).toContain('<svg');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('Error.');
    expect(html).toContain('Nope');
  });
});

describe('CheckAgainButton', () => {
  it('re-runs the check by reloading', async () => {
    const original = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...original, reload: reloadSpy },
    });
    render(<CheckAgainButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(reloadSpy).toHaveBeenCalledOnce());
    Object.defineProperty(window, 'location', { configurable: true, value: original });
  });
});
