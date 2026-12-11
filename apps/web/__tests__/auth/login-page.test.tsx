import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const { resolveAuthPageBrandingMock } = vi.hoisted(() => ({
  resolveAuthPageBrandingMock: vi.fn(),
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('@/components/auth/login-form', () => ({
  LoginForm: () => <form aria-label="Login form" />,
}));

vi.mock('@/lib/auth/resolve-auth-page-branding', () => ({
  resolveAuthPageBranding: resolveAuthPageBrandingMock,
}));

import LoginPage from '../../src/app/auth/login/page';

const GENERIC = { theme: { communityType: 'condo_718' }, communityName: null, hasTenantContext: false, logoUrl: null, cssVars: {} };

async function render(
  searchParams: Record<string, string> = {},
  branding: Record<string, unknown> = GENERIC,
) {
  resolveAuthPageBrandingMock.mockResolvedValue(branding);
  const element = await LoginPage({ searchParams: Promise.resolve(searchParams) });
  return renderToStaticMarkup(element);
}

describe('login page', () => {
  it('renders a signup CTA', async () => {
    const html = await render();
    expect(html).toContain('href="/signup"');
    expect(html).toContain('Create your account');
  });

  it('shows one decorative photo, only in the desktop margin', async () => {
    const html = await render();
    const aside = html.match(/<aside[\s\S]*?<\/aside>/)?.[0] ?? '';
    expect(aside).toMatch(/class="hidden [^"]*lg:flex/);
    expect(aside.match(/<img\b/g)).toHaveLength(1);
    expect(aside).toMatch(/<img[^>]*alt=""/);
    expect(aside).toContain('who-condo');
    // Phones get a 1px slot, so they fetch only the smallest variant.
    expect(aside).toContain('sizes="(min-width: 1024px) 28rem, 1px"');
    expect(html.replace(aside, '')).not.toContain('<img');
  });

  it('has no gradient or "Welcome back" eyebrow', async () => {
    const html = await render();
    expect(html).not.toContain('bg-gradient');
    expect(html).not.toContain('Welcome back');
  });

  it('renders exactly one main and one h1', async () => {
    const html = await render();
    expect(html.match(/<main\b/g)).toHaveLength(1);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain('Sign in to PropertyPro');
  });

  it('shows the PropertyPro wordmark at every width', async () => {
    const html = await render();
    expect(html).toContain('PropertyPro</span>');
    expect(html).not.toContain('min-[900px]:hidden');
  });

  it('puts the margin words in the aside as plain text', async () => {
    const html = await render();
    const aside = html.match(/<aside[\s\S]*?<\/aside>/)?.[0] ?? '';
    expect(aside).toContain('Statutory documents are tracked against their posting deadlines');
    expect(aside).not.toContain('posted on time');
    expect(aside).toContain('Florida');
    expect(aside).not.toContain('<ul');
    expect(aside).not.toContain('<svg');
  });

  it('keeps tenant branding: logo, name and colours', async () => {
    const html = await render(
      {},
      {
        communityName: 'Sunset Condos',
        hasTenantContext: true,
        logoUrl: 'https://cdn.example/logo.png',
        theme: { communityType: 'condo_718' },
        cssVars: { '--theme-primary': '#123456' },
      },
    );
    expect(html).toContain('https://cdn.example/logo.png');
    expect(html).toContain('Sign in to Sunset Condos');
    expect(html).toContain('--theme-primary:#123456');
  });

  it('shows the reset-success notice with an icon and words', async () => {
    const html = await render({ reset: 'success' });
    expect(html).toContain('role="status"');
    expect(html).toContain('Password updated.');
    expect(html).toContain('Sign in with your new password');
    expect(html).toMatch(/role="status"[\s\S]*?<svg/);
  });

  it('association margin names the statutes, the board and owners', async () => {
    const html = await render({}, { ...GENERIC, theme: { communityType: 'hoa_720' } });
    const aside = html.match(/<aside[\s\S]*?<\/aside>/)?.[0] ?? '';
    expect(aside).toContain('§718');
    expect(aside).toContain('board');
  });

  it('apartment margin has no statutes, board or owners', async () => {
    const html = await render(
      {},
      { ...GENERIC, communityName: 'Sunset Ridge', hasTenantContext: true, theme: { communityType: 'apartment' } },
    );
    const aside = html.match(/<aside[\s\S]*?<\/aside>/)?.[0] ?? '';
    expect(aside).toContain('maintenance requests and packages');
    expect(aside).not.toMatch(/§|718|720|board|owner|statut/i);
  });
});
