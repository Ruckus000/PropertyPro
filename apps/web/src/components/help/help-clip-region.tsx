'use client';

/**
 * Plays the clips inside a server-rendered help center article. The page
 * itself is a server component, and MediaFrame's markup is inert, so without
 * this a clip there never starts and its play button does nothing.
 * `display: contents` keeps the wrapper out of the page's layout.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { enhanceHelpClips } from '@/components/help/clip-playback';

export function HelpClipRegion({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    return enhanceHelpClips(root);
  }, []);

  return (
    <div ref={ref} data-help-clips className="contents">
      {children}
    </div>
  );
}
