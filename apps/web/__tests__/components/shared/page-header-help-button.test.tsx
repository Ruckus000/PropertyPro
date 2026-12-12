// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HelpWidgetProvider } from '@/components/help/help-widget-provider';
import {
  PageHeaderHelpButton,
  useHelpButtonAvailable,
} from '@/components/shared/page-header-help-button';

function Availability() {
  return <span data-testid="available">{String(useHelpButtonAvailable())}</span>;
}

function renderWith(provider: boolean | 'no-community') {
  const content = (
    <>
      <PageHeaderHelpButton />
      <Availability />
    </>
  );
  if (provider === false) return render(content);
  return render(
    <HelpWidgetProvider available={provider === true}>{content}</HelpWidgetProvider>,
  );
}

beforeEach(() => {
  // The provider's `?` shortcut asks for the pointer type; jsdom has no matchMedia.
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

describe('PageHeaderHelpButton', () => {
  it('does not print', () => {
    renderWith(true);
    expect(screen.getByRole('button', { name: 'Open help for this page' })).toHaveAttribute('data-print-hide');
  });

  it('renders with a provider and a community, with no env var', () => {
    renderWith(true);
    expect(screen.getByRole('button', { name: 'Open help for this page' })).toBeInTheDocument();
    expect(screen.getByTestId('available')).toHaveTextContent('true');
  });

  it('renders nothing without a provider', () => {
    renderWith(false);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByTestId('available')).toHaveTextContent('false');
  });

  it('renders nothing where help is unavailable (no community)', () => {
    renderWith('no-community');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByTestId('available')).toHaveTextContent('false');
  });
});
