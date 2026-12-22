import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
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
  /** jsdom does not play media: make play/pause flip `paused` and fire their events. */
  function fakePlayback(video: HTMLVideoElement) {
    let paused = true;
    Object.defineProperty(video, 'paused', { get: () => paused, configurable: true });
    video.play = vi.fn(async () => {
      paused = false;
      fireEvent.play(video);
    });
    video.pause = vi.fn(() => {
      paused = true;
      fireEvent.pause(video);
    });
  }
  const inView = (video: Element, isIntersecting: boolean) =>
    callback([{ target: video, isIntersecting } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);

  it('plays and pauses a clip from the same button, which never goes away', () => {
    const { container } = renderClip();
    const button = container.querySelector('[data-media-play]') as HTMLElement;
    const video = container.querySelector('video')!;
    fakePlayback(video);

    fireEvent.click(button);
    expect(video.paused).toBe(false);
    expect(button.hidden).toBe(false);
    expect(button).toHaveAttribute('data-playing');
    expect(button).toHaveAccessibleName('Pause: Uploading a document');

    fireEvent.click(button);
    expect(video.paused).toBe(true);
    expect(button).not.toHaveAttribute('data-playing');
    expect(button).toHaveAccessibleName('Play: Uploading a document');
  });

  it('leaves a clip the reader paused alone when it scrolls back into view', () => {
    const { container } = renderClip();
    const button = container.querySelector('[data-media-play]') as HTMLElement;
    const video = container.querySelector('video')!;
    fakePlayback(video);

    inView(video, true);
    expect(video.paused).toBe(false);
    // Scrolled away and back, untouched: it resumes.
    inView(video, false);
    inView(video, true);
    expect(video.paused).toBe(false);

    fireEvent.click(button);
    inView(video, false);
    inView(video, true);
    expect(video.paused).toBe(true);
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
