import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// jsdom doesn't implement window.matchMedia — stub it so the keyboard-shortcut
// useEffect in HelpWidgetProvider doesn't throw.
beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === '(pointer: fine)',
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});
import {
  HelpWidgetProvider,
  useHelpWidget,
} from '../../src/components/help/help-widget-provider';

function Probe() {
  const { isOpen, selectedArticle, openArticle, close } = useHelpWidget();
  return (
    <div>
      <span data-testid="open">{String(isOpen)}</span>
      <span data-testid="selected">
        {selectedArticle ? `${selectedArticle.category}/${selectedArticle.slug}` : 'null'}
      </span>
      <button onClick={() => openArticle('compliance', 'fixing-gaps')}>open</button>
      <button onClick={close}>close</button>
    </div>
  );
}

describe('HelpWidgetProvider — selectedArticle', () => {
  it('defaults selectedArticle to null and isOpen to false', () => {
    render(
      <HelpWidgetProvider>
        <Probe />
      </HelpWidgetProvider>,
    );
    expect(screen.getByTestId('open')).toHaveTextContent('false');
    expect(screen.getByTestId('selected')).toHaveTextContent('null');
  });

  it('openArticle sets selectedArticle and opens the widget', () => {
    render(
      <HelpWidgetProvider>
        <Probe />
      </HelpWidgetProvider>,
    );
    act(() => {
      screen.getByText('open').click();
    });
    expect(screen.getByTestId('open')).toHaveTextContent('true');
    expect(screen.getByTestId('selected')).toHaveTextContent('compliance/fixing-gaps');
  });

  it('close clears selectedArticle and closes the widget', () => {
    render(
      <HelpWidgetProvider>
        <Probe />
      </HelpWidgetProvider>,
    );
    act(() => {
      screen.getByText('open').click();
    });
    act(() => {
      screen.getByText('close').click();
    });
    expect(screen.getByTestId('open')).toHaveTextContent('false');
    expect(screen.getByTestId('selected')).toHaveTextContent('null');
  });
});

describe('HelpWidgetProvider — closing clears the article', () => {
  function Toggler() {
    const { isOpen, selectedArticle, openArticle, toggle } = useHelpWidget();
    return (
      <div>
        <span data-testid="open">{String(isOpen)}</span>
        <span data-testid="selected">
          {selectedArticle ? `${selectedArticle.category}/${selectedArticle.slug}` : 'null'}
        </span>
        <button onClick={() => openArticle('compliance', 'fixing-gaps')}>open</button>
        <button onClick={toggle}>toggle</button>
      </div>
    );
  }

  it('? while open closes and clears the article stack', () => {
    render(
      <HelpWidgetProvider>
        <Toggler />
      </HelpWidgetProvider>,
    );
    fireEvent.click(screen.getByText('open'));
    expect(screen.getByTestId('selected')).toHaveTextContent('compliance/fixing-gaps');
    fireEvent.keyDown(document.body, { key: '?' });
    expect(screen.getByTestId('open')).toHaveTextContent('false');
    expect(screen.getByTestId('selected')).toHaveTextContent('null');
  });

  it('toggle while open closes and clears the article stack', () => {
    render(
      <HelpWidgetProvider>
        <Toggler />
      </HelpWidgetProvider>,
    );
    fireEvent.click(screen.getByText('open'));
    fireEvent.click(screen.getByText('toggle'));
    expect(screen.getByTestId('open')).toHaveTextContent('false');
    expect(screen.getByTestId('selected')).toHaveTextContent('null');
  });
});

describe('HelpWidgetProvider — the ? shortcut', () => {
  it('toggles the dialog on a pointer device when help is available', () => {
    render(
      <HelpWidgetProvider>
        <Probe />
      </HelpWidgetProvider>,
    );
    fireEvent.keyDown(document.body, { key: '?' });
    expect(screen.getByTestId('open')).toHaveTextContent('true');
  });

  it('does nothing where help is unavailable (no community)', () => {
    render(
      <HelpWidgetProvider available={false}>
        <Probe />
      </HelpWidgetProvider>,
    );
    fireEvent.keyDown(document.body, { key: '?' });
    expect(screen.getByTestId('open')).toHaveTextContent('false');
  });
});
