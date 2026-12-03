// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { KeyFigureBand } from '../key-figure-band';

describe('KeyFigureBand', () => {
  it('renders one dt per figure', () => {
    render(
      <KeyFigureBand
        figures={[1, 2, 3, 4, 5].map((n) => ({ label: `Figure ${n}`, value: n }))}
      />,
    );
    expect(document.querySelectorAll('dt')).toHaveLength(5);
  });

  it('renders a zero value as 0 (anti-vacuity for the unavailable case)', () => {
    render(<KeyFigureBand figures={[{ label: 'Open items', value: 0 }]} />);
    expect(screen.getByText('Open items').closest('div')?.querySelector('dd')?.textContent).toBe('0');
  });

  it("unavailable says Couldn't load and shows no digit", () => {
    render(<KeyFigureBand figures={[{ label: 'Open items', value: 7, state: 'unavailable' }]} />);
    const dd = screen.getByText('Open items').closest('div')!.querySelector('dd')!;
    expect(dd.textContent).toContain("Couldn't load");
    expect(dd.textContent).not.toMatch(/\d/);
  });

  it('loading renders a busy skeleton and no value', () => {
    render(<KeyFigureBand figures={[{ label: 'Open items', value: 7, state: 'loading' }]} />);
    const dd = screen.getByText('Open items').closest('div')!.querySelector('dd')!;
    expect(dd.querySelector('[aria-busy="true"]')).toBeTruthy();
    expect(dd.textContent).not.toMatch(/\d/);
  });

  it('href renders a link named by label and value, through linkComponent when given', () => {
    const Link = ({ href, children, className }: { href?: string; children?: React.ReactNode; className?: string }) => (
      <a data-testid="custom" href={href} className={className}>{children}</a>
    );
    render(<KeyFigureBand figures={[{ label: 'Open', value: 12, href: '/x' }]} linkComponent={Link} />);
    const link = screen.getByRole('link', { name: 'Open: 12' });
    expect(link.getAttribute('href')).toBe('/x');
    expect(screen.getByTestId('custom')).toBe(link);
  });

  it('renders meta and status', () => {
    render(<KeyFigureBand figures={[{ label: 'Due', value: 3, meta: 'next Friday', status: <span>Soon</span> }]} />);
    expect(screen.getByText('next Friday')).toBeTruthy();
    expect(screen.getByText('Soon')).toBeTruthy();
  });

  it('loading carries screen-reader text', () => {
    render(<KeyFigureBand figures={[{ label: 'Open', state: 'loading' }]} />);
    expect(screen.getByText('Loading').className).toContain('sr-only');
  });

  it('a figure with no value and no state reads as unavailable', () => {
    render(<KeyFigureBand figures={[{ label: 'Open' }]} />);
    expect(screen.getByText("Couldn't load")).toBeTruthy();
  });

  it('two figures with the same label both render', () => {
    render(<KeyFigureBand figures={[{ label: 'Open', value: 1 }, { label: 'Open', value: 2 }]} />);
    expect(document.querySelectorAll('dt')).toHaveLength(2);
  });

  it('unavailable hides meta and status', () => {
    render(
      <KeyFigureBand
        figures={[{ label: 'Open', state: 'unavailable', meta: 'stale meta', status: <span>stale status</span> }]}
      />,
    );
    expect(screen.queryByText('stale meta')).toBeNull();
    expect(screen.queryByText('stale status')).toBeNull();
  });

  it('a linked figure is named by its label and its value', () => {
    render(<KeyFigureBand figures={[{ label: 'Open violations', value: 12, href: '/violations' }]} />);
    expect(screen.getByRole('link', { name: 'Open violations: 12' })).toBeTruthy();
  });
});
