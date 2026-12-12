// @vitest-environment jsdom
import { act, cleanup, render, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PrintRunningHead } from '@/components/layout/print-running-head';

afterEach(() => {
  cleanup();
  document.title = '';
  document.getElementById('t')?.remove();
});

describe('PrintRunningHead', () => {
  it('is print-only', () => {
    const { container } = render(<PrintRunningHead communityName="Sunset Condos" timeZone="America/New_York" />);
    expect(container.firstElementChild).toHaveAttribute('data-print-only');
  });

  it('reads the page title, community and a Printed stamp when printing starts', () => {
    document.body.insertAdjacentHTML('beforeend', '<h1 id="t">Packages</h1>');
    const { container } = render(<PrintRunningHead communityName="Sunset Condos" timeZone="America/New_York" />);
    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    const head = container.firstElementChild as HTMLElement;
    expect(head).toHaveTextContent('Packages');
    expect(head).toHaveTextContent('Sunset Condos');
    expect(within(head).getByText(/^Printed /)).toBeInTheDocument();
  });

  it('falls back to the document title when the page has no h1', () => {
    document.title = 'Fallback title';
    const { container } = render(<PrintRunningHead communityName="Sunset Condos" timeZone="America/New_York" />);
    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    expect(container).toHaveTextContent('Fallback title');
  });

  it('has the text in the DOM synchronously inside beforeprint, with no act() around it', () => {
    document.body.insertAdjacentHTML('beforeend', '<div data-page-header><h1 id="t">Violations</h1></div>');
    const { container } = render(<PrintRunningHead communityName="Sunset Condos" timeZone="America/New_York" />);
    let seen = '';
    window.addEventListener('beforeprint', () => {
      seen = container.textContent ?? '';
    });
    // Registered after the component's own listener, so it sees the DOM the browser would print.
    window.dispatchEvent(new Event('beforeprint'));
    expect(seen).toContain('Violations');
    expect(seen).toContain('Printed ');
  });
});
