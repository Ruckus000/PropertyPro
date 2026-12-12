// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import NotFound from '@/app/not-found';
import TenantNotFound from '@/app/(public)/[subdomain]/not-found';

describe.each([
  ['root', NotFound, 'Page not found'],
  ['tenant', TenantNotFound, 'Community Not Found'],
])('%s not-found', (_n, Page, title) => {
  it('shows PropertyPro in the bar, the h1, one main, and no link-colour eyebrow', () => {
    const { container } = render(<Page />);
    expect(screen.getByText('PropertyPro')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(container.querySelector('.text-content-link')).toBeNull();
  });
});
