import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const { brandingMock } = vi.hoisted(() => ({
  brandingMock: vi.fn(),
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
import { AuthError, AuthFrame } from '../../src/components/auth/auth-frame';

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
    expect(html).toMatch(/href="\/signup"[^>]*>[^<]*Back to sign up/);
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

  it('main carries the skip-link id and tenant cssVars', async () => {
    brandingMock.mockResolvedValue({ ...plain, cssVars: { '--theme-primary': '#123456' } });
    const html = renderToStaticMarkup(await ForgotPasswordPage());
    expect(html).toMatch(/<main[^>]*id="main-content"/);
    expect(html).toMatch(/<main[^>]*--theme-primary:#123456/);
  });
  it('legal links open in a new tab with a hint', async () => {
    const html = renderToStaticMarkup(await ForgotPasswordPage());
    expect(html).toMatch(/href="\/legal\/terms"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/);
    expect(html).toContain('(opens in a new tab)');
  });
  it('named community: logo alt is empty so the name is not read twice', async () => {
    brandingMock.mockResolvedValue({ ...plain, communityName: 'Sunset Condos', logoUrl: 'https://x/l.png' });
    expect(renderToStaticMarkup(await ForgotPasswordPage())).toContain('alt=""');
  });
  it('verify-email Check again links to returnTo', async () => {
    const html = renderToStaticMarkup(
      await VerifyEmailPage({ searchParams: Promise.resolve({ returnTo: '/dashboard?x=1' }) }),
    );
    expect(html).toMatch(/href="\/dashboard\?x=1"[^>]*>Check again/);
    expect(html).not.toContain('I have verified');
  });
  it('invalid invite offers a way to sign in', async () => {
    const html = renderToStaticMarkup(await AcceptInvitePage({ searchParams: Promise.resolve({}) }));
    expect(html).toMatch(/href="\/auth\/login"[^>]*>Go to sign in/);
  });
});

describe('AuthError warning tone', () => {
  it('has an icon and a word', () => {
    const html = renderToStaticMarkup(<AuthError tone="warning" word="Not saved">x</AuthError>);
    expect(html).toContain('Not saved.');
    expect(html).toContain('<svg');
  });
});

describe('AuthFrame progress and width', () => {
  it('puts progress between the wordmark and the h1', () => {
    const html = renderToStaticMarkup(
      <AuthFrame title="T" progress={<ol data-testid="strip" />}>
        <p>body</p>
      </AuthFrame>,
    );
    expect(html.indexOf('PropertyPro')).toBeLessThan(html.indexOf('data-testid="strip"'));
    expect(html.indexOf('data-testid="strip"')).toBeLessThan(html.indexOf('<h1'));
  });
  it('renders no progress by default', () => {
    expect(renderToStaticMarkup(<AuthFrame title="T" />)).not.toContain('<ol');
  });
  it('is max-w-sm by default and max-w-xl when wide', () => {
    const narrow = renderToStaticMarkup(<AuthFrame title="T" />);
    expect(narrow).toContain('mx-auto w-full max-w-sm');
    expect(narrow).not.toContain('max-w-xl');
    const wide = renderToStaticMarkup(<AuthFrame title="T" width="wide" />);
    expect(wide).toContain('mx-auto w-full max-w-xl');
    expect(wide).not.toContain('max-w-sm');
  });
});
