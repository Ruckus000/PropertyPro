/**
 * PageHeader — toolbar-only chrome with a visually-hidden title.
 *
 * A design decision transferred from the PropertyPro prototype ("no page
 * titles or descriptions — the rail already says which page you are on"):
 * the h1 is kept for the breadcrumb leaf and assistive tech but not painted,
 * the description is not painted at all, and what remains is a toolbar — any
 * left-slot content, then the actions and Help at the right edge. When nothing
 * would paint, nothing paints: no empty band above the content.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

// Help is unavailable here — no provider, flag unset — which is also the state
// production ships in today. The toolbar must not reserve space for it.
vi.mock('@/components/help/help-widget-provider', () => ({
  useHelpWidgetOptional: () => null,
}));

import { PageHeader } from '@/components/shared/page-header';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';

describe('PageHeader', () => {
  it('keeps the title as an h1 for the breadcrumb leaf and screen readers, but does not paint it', () => {
    render(<PageHeader title="Q3 Board Minutes" />);

    const h1 = screen.getByRole('heading', { level: 1, name: 'Q3 Board Minutes' });
    expect(h1).toHaveClass('sr-only');
    // Exactly what shell-breadcrumbs.tsx reads for the leaf label.
    expect(document.querySelector('[data-page-header] h1')?.textContent).toBe('Q3 Board Minutes');
  });

  it('does not paint the description', () => {
    render(<PageHeader title="Documents" description="Every record the statute requires." />);

    expect(screen.queryByText('Every record the statute requires.')).not.toBeInTheDocument();
  });

  it('renders the actions in the toolbar', () => {
    render(<PageHeader title="Documents" actions={<button type="button">Upload Document</button>} />);

    expect(screen.getByRole('button', { name: 'Upload Document' })).toBeInTheDocument();
  });

  it('renders left-slot children in the toolbar', () => {
    render(
      <PageHeader title="Documents">
        <span>Filters</span>
      </PageHeader>,
    );

    expect(screen.getByText('Filters')).toBeInTheDocument();
  });

  it('paints nothing when there is nothing to show but the title', () => {
    const { container } = render(<PageHeader title="Documents" />);

    const header = container.querySelector('[data-page-header]');
    expect(header).not.toBeNull();
    // Only the hidden h1 — no toolbar row, so no band above the content.
    expect(header!.children).toHaveLength(1);
    expect(header!.firstElementChild?.tagName).toBe('H1');
  });

  it('paints the title, description and place mark inside a PageLayout', () => {
    const { container } = render(
      <PageLayout
        template="list"
        header={<PageHeader title="Packages" description="Log deliveries as they arrive." icon={<svg data-testid="mark" />} />}
      >
        x
      </PageLayout>,
    );
    const h1 = screen.getByRole('heading', { level: 1, name: 'Packages' });
    expect(h1).not.toHaveClass('sr-only');
    expect(screen.getByText('Log deliveries as they arrive.')).toBeVisible();
    expect(screen.getByTestId('mark').closest('[aria-hidden="true"]')).not.toBeNull();
    expect(container.querySelector('[data-page-header] [aria-hidden="true"] [data-testid="mark"]')).not.toBeNull();
  });

  it('draws no place mark without an icon', () => {
    const { container } = render(
      <PageLayout template="list" header={<PageHeader title="X" hideHelpButton />}>
        x
      </PageLayout>,
    );
    expect(container.querySelector('[data-page-header] svg')).toBeNull();
  });

  it('does not render an icon outside a PageLayout', () => {
    render(<PageHeader title="Packages" icon={<svg data-testid="mark" />} />);
    expect(screen.queryByTestId('mark')).toBeNull();
  });

  it('still hides the title and drops the description outside a PageLayout', () => {
    render(<PageHeader title="Packages" description="Log deliveries as they arrive." />);
    expect(screen.getByRole('heading', { level: 1, name: 'Packages' })).toHaveClass('sr-only');
    expect(screen.queryByText('Log deliveries as they arrive.')).toBeNull();
  });

  it('puts the actions on the title row inside a PageLayout, children on their own row', () => {
    render(
      <PageLayout
        template="list"
        header={
          <PageHeader title="Packages" description="Log deliveries." actions={<button type="button">Log a package</button>}>
            <span>Filters</span>
          </PageHeader>
        }
      >
        x
      </PageLayout>,
    );
    const h1 = screen.getByRole('heading', { level: 1, name: 'Packages' });
    const action = screen.getByRole('button', { name: 'Log a package' });
    const titleRow = h1.closest('[data-page-header]')!.firstElementChild!;
    expect(titleRow).toContainElement(action);
    expect(titleRow).toHaveClass('sm:justify-between');
    // Filters are not in the title row, and the description sits after it.
    expect(titleRow).not.toContainElement(screen.getByText('Filters'));
    expect(titleRow.nextElementSibling).toBe(screen.getByText('Log deliveries.'));
  });

  it('keeps the actions in a separate toolbar row, away from the h1, outside a PageLayout', () => {
    render(<PageHeader title="Documents" actions={<button type="button">Upload Document</button>} />);
    const h1 = screen.getByRole('heading', { level: 1, name: 'Documents' });
    const header = h1.parentElement!;
    expect(h1.nextElementSibling).toContainElement(screen.getByRole('button', { name: 'Upload Document' }));
    expect(header.children).toHaveLength(2);
    expect(header.children[1]).toHaveClass('sm:flex-row');
  });

  it('lets the status drop below the title instead of overlapping it, away from the place mark', () => {
    render(
      <PageLayout
        template="detail"
        header={
          <PageHeader title="Violation #3" icon={<svg data-testid="mark" />} status={<span>Hearing scheduled</span>} />
        }
      >
        x
      </PageLayout>,
    );
    const h1 = screen.getByRole('heading', { level: 1 });
    const group = h1.parentElement!;
    // The title and its status share one box that wraps; the mark is outside it,
    // so a wrapped title never leaves the mark alone on a line.
    expect(group).toContainElement(screen.getByText('Hearing scheduled'));
    expect(group).toHaveClass('flex-wrap', 'min-w-0');
    expect(group).not.toContainElement(screen.getByTestId('mark'));
    // One word longer than the row breaks rather than running out of it.
    expect(h1).toHaveClass('break-words');
  });
});
