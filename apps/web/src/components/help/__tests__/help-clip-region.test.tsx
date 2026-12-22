import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { HelpClipRegion } from '@/components/help/help-clip-region';
import { MediaFrame } from '@/components/help/media-frame';

function renderClip() {
  return render(
    <HelpClipRegion>
      <article>
        <MediaFrame
          src="/help/manager/documents/upload-document/hero.mp4"
          poster="/help/manager/documents/upload-document/hero-poster.webp"
          alt="Uploading a document"
          width={1440}
          height={900}
        />
      </article>
    </HelpClipRegion>,
  );
}

let reducedMotion = false;
const originalObserver = window.IntersectionObserver;
let observed: Element[] = [];
let callback: IntersectionObserverCallback = () => {};

beforeEach(() => {
  reducedMotion = false;
  observed = [];
  window.matchMedia = vi.fn().mockImplementation(() => ({
    matches: reducedMotion,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
  window.IntersectionObserver = class {
    constructor(cb: IntersectionObserverCallback) {
      callback = cb;
    }
    observe(el: Element) {
      observed.push(el);
    }
    disconnect() {}
  } as unknown as typeof IntersectionObserver;
});

afterEach(() => {
  window.IntersectionObserver = originalObserver;
  vi.restoreAllMocks();
});

describe('HelpClipRegion (help center pages)', () => {
  it('plays a clip from its play button, and hides the button while it plays', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const { container } = renderClip();
    const button = container.querySelector('[data-media-play]') as HTMLElement;
    await act(async () => {
      fireEvent.click(button);
    });
    expect(play).toHaveBeenCalledTimes(1);
    const video = container.querySelector('video')!;
    Object.defineProperty(video, 'paused', { value: false, configurable: true });
    fireEvent.play(video);
    expect(button.hidden).toBe(true);
  });

  it('starts a clip once it is in view', () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const { container } = renderClip();
    const video = container.querySelector('video')!;
    expect(observed).toEqual([video]);
    callback([{ target: video, isIntersecting: true } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('never starts a clip on its own when reduced motion is set', () => {
    reducedMotion = true;
    renderClip();
    expect(observed).toEqual([]);
  });
});
