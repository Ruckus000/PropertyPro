/**
 * The rail's tooltip: one hand-made, fixed-position element per sidebar. It is
 * shown only when a row's label is visually hidden (read from the element's
 * computed style, never from the window's width), on a mouse or pen pointer
 * and on keyboard focus; it can be hovered, and Escape, blur, a click and a
 * scroll of the list put it away.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderSidebar } from './fixtures/sidebar-test-kit';

vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/hooks/use-user-communities', () => ({ useUserCommunities: () => ({ data: undefined }) }));
vi.mock('@/components/layout/use-nav-badges', () => ({
  useNavBadges: () => ({ pendingJoinRequests: 0, missingRecords: 0 }),
}));
vi.mock('@/components/billing/upgrade-dialog', () => ({ UpgradeDialog: () => null }));
vi.mock('@/components/layout/community-picker-dialog', () => ({ CommunityPickerDialog: () => null }));

// What `nav-rail:sr-only` does to a label in the rail, as a plain rule jsdom can compute.
let railStyle: HTMLStyleElement | null = null;
function labelsHidden(hidden: boolean) {
  railStyle?.remove();
  railStyle = null;
  if (!hidden) return;
  railStyle = document.createElement('style');
  railStyle.textContent = '[data-nav-label] { position: absolute; }';
  document.head.append(railStyle);
}

const tooltip = () => document.body.querySelector<HTMLElement>('[data-rail-tooltip]');
const row = (name: string) => screen.getByRole('link', { name });

beforeEach(() => {
  vi.useFakeTimers();
  labelsHidden(true);
});
afterEach(() => {
  vi.useRealTimers();
  labelsHidden(false);
});

describe('RailTooltip', () => {
  it('shows the row\'s name on pointer enter, aria-hidden and outside the list', () => {
    renderSidebar({ form: 'rail' });
    fireEvent.pointerOver(row('Documents'));
    expect(tooltip()).toHaveTextContent('Documents');
    expect(tooltip()).toHaveAttribute('aria-hidden', 'true');
    expect(tooltip()!.parentElement).toBe(document.body);
    expect(tooltip()).toHaveClass('fixed');
  });

  it('does not show when the label is visible', () => {
    labelsHidden(false);
    renderSidebar();
    fireEvent.pointerOver(row('Documents'));
    expect(tooltip()).toBeNull();
  });

  it('does not show for touch', () => {
    renderSidebar({ form: 'rail' });
    fireEvent.pointerOver(row('Documents'), { pointerType: 'touch' });
    expect(tooltip()).toBeNull();
  });

  it('shows on keyboard focus only when the label is hidden', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    renderSidebar({ form: 'rail' });
    await user.tab();
    expect(row('Dashboard')).toHaveFocus();
    expect(tooltip()).toHaveTextContent('Dashboard');
    await user.tab({ shift: true });
    expect(tooltip()).toBeNull();
    labelsHidden(false);
    await user.tab();
    expect(tooltip()).toBeNull();
  });

  it('stays while the pointer is on the tooltip, and goes when it leaves', () => {
    renderSidebar({ form: 'rail' });
    fireEvent.pointerOver(row('Documents'));
    fireEvent.pointerLeave(screen.getByRole('navigation'));
    act(() => void vi.advanceTimersByTime(40));
    fireEvent.pointerEnter(tooltip()!);
    act(() => void vi.advanceTimersByTime(1000));
    expect(tooltip()).not.toBeNull();
    fireEvent.pointerLeave(tooltip()!);
    act(() => void vi.advanceTimersByTime(1000));
    expect(tooltip()).toBeNull();
  });

  it('goes when the pointer leaves the list', () => {
    renderSidebar({ form: 'rail' });
    fireEvent.pointerOver(row('Documents'));
    fireEvent.pointerLeave(screen.getByRole('navigation'));
    act(() => void vi.advanceTimersByTime(1000));
    expect(tooltip()).toBeNull();
  });

  it('Escape puts it away without moving focus', () => {
    renderSidebar({ form: 'rail' });
    const documents = row('Documents');
    act(() => documents.focus());
    fireEvent.pointerOver(documents);
    expect(tooltip()).not.toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(tooltip()).toBeNull();
    expect(documents).toHaveFocus();
  });

  it('goes on blur, click and scroll of the list', () => {
    renderSidebar({ form: 'rail' });
    const documents = row('Documents');
    fireEvent.pointerOver(documents);
    fireEvent.blur(documents);
    expect(tooltip()).toBeNull();
    fireEvent.pointerOver(documents);
    fireEvent.click(documents);
    expect(tooltip()).toBeNull();
    fireEvent.pointerOver(documents);
    fireEvent.scroll(screen.getByRole('navigation'));
    expect(tooltip()).toBeNull();
  });

  it('goes with the sidebar', () => {
    const { unmount } = renderSidebar({ form: 'rail' });
    fireEvent.pointerOver(row('Documents'));
    unmount();
    expect(tooltip()).toBeNull();
  });

  it('follows the pointer from one row to the next', () => {
    renderSidebar({ form: 'rail' });
    fireEvent.pointerOver(row('Documents'));
    fireEvent.pointerOver(row('Meetings'));
    expect(document.body.querySelectorAll('[data-rail-tooltip]')).toHaveLength(1);
    expect(tooltip()).toHaveTextContent('Meetings');
  });
});

describe('no library tooltip in the shell', () => {
  it('nothing under components/layout imports @radix-ui/react-tooltip or ui/tooltip', () => {
    const dir = join(__dirname, '..', '..', 'src', 'components', 'layout');
    const files = readdirSync(dir).filter((f) => /\.(ts|tsx)$/.test(f));
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      const code = readFileSync(join(dir, f), 'utf8');
      expect(code, f).not.toMatch(/from ['"](@radix-ui\/react-tooltip|@\/components\/ui\/tooltip)['"]/);
    }
  });
});
