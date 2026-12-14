/**
 * The website thumbnail (`LookPreviewFrame` with `fit`) must never be drawn
 * wider than its box. The server cannot measure the box, so a scale guessed
 * there drew the frame 36px past the dashboard's website card at a 320px
 * screen until the page hydrated, which e2e/responsive-overflow.spec.ts caught.
 * The frame now waits for its first measurement.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { LookPreviewFrame } from '@/components/website-home/look-preview-frame';

const observers: Array<() => void> = [];

class FakeResizeObserver {
  constructor(private readonly callback: () => void) {
    observers.push(() => this.callback());
  }
  observe() {}
  disconnect() {}
}

function setBoxWidth(width: number) {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width });
}

afterEach(() => {
  vi.unstubAllGlobals();
  observers.length = 0;
  setBoxWidth(0);
});

function renderThumbnail() {
  return render(
    <LookPreviewFrame communityId={7} lookId={null} title="Preview" width={1120} height={800} fit />,
  );
}

describe('LookPreviewFrame (fit)', () => {
  it('draws no frame before its box has been measured', () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    setBoxWidth(0);
    renderThumbnail();
    expect(screen.queryByTestId('look-preview-frame')).toBeNull();
  });

  it('draws the frame scaled to its box once measured', () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    setBoxWidth(0);
    renderThumbnail();
    setBoxWidth(244);
    act(() => observers.forEach((notify) => notify()));
    const frame = screen.getByTestId('look-preview-frame');
    expect(frame.style.transform).toBe(`scale(${244 / 1120})`);
  });

  it('draws the frame at once when it is page-sized (no fit)', () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    render(<LookPreviewFrame communityId={7} lookId={null} title="Preview" width={1120} height={800} />);
    expect(screen.getByTestId('look-preview-frame').style.transform).toBe('');
  });
});
