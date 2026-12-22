/**
 * Clip playback for help article media, shared by both places a guide is
 * read: the help window (HelpArticleBody) and the help center pages
 * (HelpClipRegion). MediaFrame renders inert markup on purpose (no
 * `autoplay`, no handlers), so this is the only thing that plays a clip.
 *
 *   - a [data-media-play] button plays and pauses its clip; `data-playing` on
 *     it is what MediaFrame styles (large and centred, or small in the corner)
 *   - clips play while in view, never under prefers-reduced-motion
 *   - a clip the reader paused stays paused when it scrolls back into view
 *
 * The button never goes away: a clip loops, so there must always be a way to
 * stop it (WCAG 2.2.2).
 *
 * Returns a cleanup that removes every listener and the observer.
 */
export function enhanceHelpClips(root: HTMLElement): () => void {
  const cleanups: Array<() => void> = [];
  const pausedByReader = new Set<HTMLVideoElement>();

  function onClick(e: MouseEvent) {
    const playButton = (e.target as HTMLElement).closest<HTMLElement>('[data-media-play]');
    if (!playButton || !root.contains(playButton)) return;
    e.preventDefault();
    const video = playButton.parentElement?.querySelector('video');
    if (!video) return;
    if (video.paused) {
      pausedByReader.delete(video);
      void video.play().catch(() => {});
    } else {
      pausedByReader.add(video);
      video.pause();
    }
  }
  root.addEventListener('click', onClick);
  cleanups.push(() => root.removeEventListener('click', onClick));

  const videos = Array.from(root.querySelectorAll<HTMLVideoElement>('video[data-media-kind="clip"]'));
  for (const video of videos) {
    const button = video.parentElement?.querySelector<HTMLElement>('[data-media-play]');
    if (!button) continue;
    const sync = () => {
      button.toggleAttribute('data-playing', !video.paused);
      button.setAttribute('aria-label', `${video.paused ? 'Play' : 'Pause'}: ${video.dataset.mediaAlt ?? ''}`);
    };
    video.addEventListener('play', sync);
    video.addEventListener('pause', sync);
    cleanups.push(() => {
      video.removeEventListener('play', sync);
      video.removeEventListener('pause', sync);
    });
  }

  // Asked only when there is a clip, so a page without one needs no matchMedia.
  const autoplay =
    videos.length > 0 &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
    typeof IntersectionObserver !== 'undefined';
  if (autoplay) {
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const video = entry.target as HTMLVideoElement;
          if (!entry.isIntersecting) video.pause();
          else if (!pausedByReader.has(video)) void video.play().catch(() => {});
        }
      },
      { threshold: 0.4 },
    );
    videos.forEach((v) => io.observe(v));
    cleanups.push(() => io.disconnect());
  }

  return () => cleanups.forEach((fn) => fn());
}
