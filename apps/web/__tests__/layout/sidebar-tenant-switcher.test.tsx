/**
 * The sidebar header: a tile with the community's first letter, its name, and
 * (with two or more communities) the whole header as the switcher button. The
 * list is loaded only when the popover opens (a `next/dynamic` chunk, to keep
 * it out of every page's first-load JS); this also pins that opening it still
 * shows each community with its avatar, the current one with a check and the
 * word "Current".
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const hook = vi.hoisted(() => ({
  state: { data: undefined as unknown, isPending: false, isError: false } as {
    data: unknown;
    isPending: boolean;
    isError: boolean;
  },
}));
vi.mock('@/hooks/use-user-communities', () => ({ useUserCommunities: () => hook.state }));

const TWO = [
  { id: 7, name: 'Sunset Condos', slug: 'sunset-condos', role: 'property_manager', displayTitle: null, communityType: 'condo_718', logoUrl: 'https://cdn/sunset.png' },
  { id: 12, name: 'Palm Shores HOA', slug: 'palm-shores-hoa', role: 'root_manager', displayTitle: null, communityType: 'hoa_720', logoUrl: null },
];

import { SidebarTenantSwitcher } from '@/components/layout/sidebar-tenant-switcher';

function setup(data: unknown, props: Partial<React.ComponentProps<typeof SidebarTenantSwitcher>> = {}) {
  hook.state = { data, isPending: data === undefined, isError: false };
  return render(
    <SidebarTenantSwitcher communityId={7} communityName="Sunset Condos" mode="community" {...props} />,
  );
}

describe('SidebarTenantSwitcher — the header', () => {
  it('with one community is plain text, with the icon\'s space reserved', () => {
    const { container } = setup([TWO[0]]);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Sunset Condos')).toBeInTheDocument();
    // Same box as the switcher: a 2rem slot where the icon will appear.
    expect(container.querySelector('span.size-8:not(.border)')).not.toBeNull();
    expect(container.querySelector('svg')).toBeNull();
  });

  it('while the communities are loading or failed to load, it is the same plain header', () => {
    setup(undefined);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Sunset Condos')).toBeInTheDocument();
  });

  it('with two or more the whole header is one button naming the current community', () => {
    setup(TWO);
    const button = screen.getByRole('button', { name: 'Switch community, current: Sunset Condos' });
    expect(button).toHaveTextContent('Sunset Condos');
    expect(button.querySelector('svg')).not.toBeNull();
  });

  it('shows the first letter in an outlined tile and the full name in title', () => {
    const { container } = setup(TWO);
    const tile = container.querySelector('span.border')!;
    expect(tile).toHaveTextContent('S');
    expect(tile).toHaveClass('size-8', 'rounded-sm', 'border-edge-strong');
    expect(screen.getByTitle('Sunset Condos')).toBeInTheDocument();
  });

  it('a long unbroken name wraps to two lines at most', () => {
    const name = 'A'.repeat(40);
    setup([TWO[0]], { communityName: name });
    const label = screen.getByText(name);
    expect(label).toHaveClass('line-clamp-2', 'break-words', 'font-display');
    expect(screen.getByTitle(name)).toBeInTheDocument();
  });

  it('with no community in scope it reads PropertyPro, with no switcher, even for many communities', () => {
    const { container } = setup(TWO, { communityId: null, communityName: null, mode: 'none' });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('PropertyPro')).toBeInTheDocument();
    expect(container.querySelector('span.border')).toHaveTextContent('P');
  });

  it('on portfolio pages it reads All communities with a building icon, and is the switcher', () => {
    const { container } = setup(TWO, { mode: 'portfolio' });
    const button = screen.getByRole('button', { name: 'Switch community, current: All communities' });
    expect(button).toHaveTextContent('All communities');
    expect(container.querySelector('span.border svg')).not.toBeNull();
  });

  it('on portfolio pages with one community it is plain text', () => {
    setup([TWO[0]], { mode: 'portfolio' });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('All communities')).toBeInTheDocument();
  });

  it('keeps the name for assistive technology in the rail', () => {
    setup(TWO);
    expect(screen.getByText('Sunset Condos')).toHaveClass('nav-rail:sr-only');
  });
});

describe('SidebarTenantSwitcher — the list', () => {
  it('opens to each community with its logo or initial, and marks the current one', async () => {
    const user = userEvent.setup();
    setup(TWO);

    await user.click(screen.getByRole('button', { name: 'Switch community, current: Sunset Condos' }));

    const sunset = (await screen.findByText('Sunset Condos', { selector: 'span.truncate.flex-1' })).closest('a')!;
    expect(sunset.querySelector('img')).toHaveAttribute('src', 'https://cdn/sunset.png');
    expect(within(sunset).getByText('Current')).toBeInTheDocument();
    expect(sunset.querySelector('svg')).not.toBeNull();
    const palm = screen.getByText('Palm Shores HOA').closest('a')!;
    expect(palm.querySelector('img')).toBeNull();
    expect(palm.querySelector('span[aria-hidden="true"]')).toHaveTextContent('P');
    expect(within(palm).queryByText('Current')).toBeNull();
  });
});
