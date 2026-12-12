import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PageLayout, useInPageLayout } from '../page-layout';
import type { AccessSentence } from '../side-panel';

// These tests assert class strings only; the real `cq` container is the layout's own root.
const about = (s: string) => s as AccessSentence;

function Probe() { return <span>{useInPageLayout() ? 'in' : 'out'}</span>; }

describe('PageLayout trail placement', () => {
  const aside = (c: HTMLElement) => c.querySelector('[data-page-grid] > div:last-child') as HTMLElement;
  it('moves a trail-only aside to row 1', () => {
    const { container } = render(<PageLayout template="list" header={null} panel={{ template: 'list', shortcuts: 's' }}>x</PageLayout>);
    expect(aside(container).className).toContain('row-start-1');
    expect(aside(container).className).not.toContain('row-start-2');
  });
  it('keeps the trail in row 2 under a lead', () => {
    const { container } = render(<PageLayout template="list" header={null} panel={{ template: 'list', glance: 'g', shortcuts: 's' }}>x</PageLayout>);
    expect(aside(container).className).toContain('row-start-2');
  });
});

describe('PageLayout', () => {
  it('keeps summary, main, more in reading order', () => {
    const { container } = render(
      <PageLayout template="list" header={<h1>Packages</h1>} panel={{ template: 'list', glance: 'g', shortcuts: 's' }}><div data-testid="main">rows</div></PageLayout>,
    );
    const order = [...container.querySelectorAll('aside, [data-testid="main"]')].map((e) => e.getAttribute('aria-label') ?? 'main');
    expect(order).toEqual(['Summary', 'main', 'More about this page']);
  });
  it('holds the panel back to a wider box on table pages', () => {
    const { container, rerender } = render(<PageLayout template="list" records="rows" header={null} panel={{ template: 'list', glance: 'g' }}>x</PageLayout>);
    expect(container.querySelector('[data-page-grid]')!.className).toMatch(/cq-lg:grid-cols/);
    rerender(<PageLayout template="list" records="table" header={null} panel={{ template: 'list', glance: 'g' }}>x</PageLayout>);
    const cls = container.querySelector('[data-page-grid]')!.className;
    expect(cls).toMatch(/cq-xl:grid-cols/);
    expect(cls).not.toMatch(/cq-lg:grid-cols/);
  });
  it('never reorders with CSS', () => {
    const { container } = render(<PageLayout template="list" header={null} panel={{ template: 'list', glance: 'g', about: about('a') }}>x</PageLayout>);
    expect(container.innerHTML).not.toMatch(/\border-(first|last|\d)/);
  });
  it('folds an About-only panel into a line under the header', () => {
    const { container } = render(<PageLayout template="list" header={<h1>Forum</h1>} panel={{ template: 'list', about: about('Anyone on the board can post.') }}>x</PageLayout>);
    expect(container.querySelector('aside')).toBeNull();
    expect(screen.getByText('Anyone on the board can post.')).toBeVisible();
  });
  it('tells descendants they are inside a layout', () => {
    render(<><Probe /><PageLayout template="list" header={<Probe />}>x</PageLayout></>);
    expect(screen.getAllByText(/in|out/).map((e) => e.textContent)).toEqual(['out', 'in']);
  });
  it('stacks the panel as a compact strip and goes vertical only from cq-lg on row pages', () => {
    const { container } = render(<PageLayout template="list" records="rows" header={null} panel={{ template: 'list', glance: 'g' }}>x</PageLayout>);
    const aside = container.querySelector('aside')!;
    expect(aside.className).toContain('flex-wrap');
    expect(aside.className).toContain('gap-x-12');
    expect(aside.className).toContain('cq-lg:flex-col');
    expect(aside.className).not.toMatch(/cq-xl:/);
    const region = aside.querySelector('section')!;
    expect(region.className).toContain('max-w-xs');
    expect(region.className).toContain('cq-lg:max-w-none');
  });
  it('never carries a cq-lg class on a table page panel, only cq-xl', () => {
    const { container } = render(<PageLayout template="list" records="table" header={null} panel={{ template: 'list', glance: 'g' }}>x</PageLayout>);
    const aside = container.querySelector('aside')!;
    expect(aside.className).toContain('cq-xl:flex-col');
    expect(aside.querySelector('section')!.className).toContain('cq-xl:max-w-none');
    expect(aside.outerHTML).not.toMatch(/cq-lg:/);
  });
});

describe('PageLayout settings frame', () => {
  afterEach(() => vi.restoreAllMocks());
  it('puts the menu before the main column', () => {
    const { container } = render(
      <PageLayout template="settings" header={null} menu={<nav aria-label="Sections">m</nav>}><div data-testid="main">x</div></PageLayout>,
    );
    const order = [...container.querySelectorAll('nav, [data-testid="main"]')].map((e) => e.getAttribute('aria-label') ?? 'main');
    expect(order).toEqual(['Sections', 'main']);
    expect(container.querySelector('[data-page-grid]')!.className).toContain('cq-lg:grid-cols-[13rem_minmax(0,1fr)]');
  });
  it('draws one column without a menu and never a panel', () => {
    const { container } = render(
      <PageLayout template="settings" header={null} panel={{ template: 'list', shortcuts: 's' }}><div data-testid="main">x</div></PageLayout>,
    );
    expect(container.querySelector('aside')).toBeNull();
    expect(container.querySelector('[data-page-grid]')!.className).not.toContain('cq-lg:grid-cols');
    expect(screen.getByTestId('main').parentElement).toHaveClass('min-w-0', 'flex', 'flex-col', 'gap-5');
  });
  it('ignores a menu on another template and warns', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<PageLayout template="list" header={null} menu={<nav aria-label="Sections">m</nav>}>x</PageLayout>);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(warn).toHaveBeenCalled();
  });
});

describe('PageLayout focus template', () => {
  it('stacks its sections in a centred column with the page rhythm', () => {
    render(<PageLayout template="focus" header={null}><div data-testid="a">a</div><div>b</div></PageLayout>);
    expect(screen.getByTestId('a').parentElement).toHaveClass('mx-auto', 'max-w-2xl', 'flex', 'flex-col', 'gap-5');
  });
  it('does not print the side panel', () => {
    const { container } = render(<PageLayout template="list" header={null} panel={{ template: 'list', glance: 'g', shortcuts: 's' }}>x</PageLayout>);
    expect(container.querySelector('aside')).toHaveAttribute('data-print-hide');
  });
  it('does not print the settings menu column', () => {
    const { container } = render(<PageLayout template="settings" header={null} menu={<nav aria-label="Sections">m</nav>}>x</PageLayout>);
    expect(container.querySelector('nav')!.parentElement).toHaveAttribute('data-print-hide');
  });
});
