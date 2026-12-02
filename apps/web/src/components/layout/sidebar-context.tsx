'use client';

/**
 * Sidebar state context — shared between AppSidebar and AppTopBar.
 *
 * - `expanded` and the folded groups are saved in the `pp_nav` cookie, which the
 *   authenticated layout reads and passes in as `initialNav`, so the server renders
 *   the right form on the first paint.
 * - `mobileOpen`: mobile drawer open state, ephemeral
 */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { serializeNavCookie, type NavState } from './nav-cookie';

// The two keys the saved choice lived in before the cookie.
const OLD_EXPANDED_KEY = 'propertypro.nav-expanded';
const OLD_SECTIONS_KEY = 'propertypro.nav-sections';

interface SidebarContextValue {
  expanded: boolean;
  toggleExpanded: () => void;
  mobileOpen: boolean;
  setMobileOpen: (v: boolean) => void;
  isGroupClosed: (label: string) => boolean;
  toggleGroup: (label: string) => void;
}

const SidebarContext = createContext<SidebarContextValue | null>(null);

function writeCookie(state: NavState) {
  try {
    document.cookie = serializeNavCookie(state, window.location.protocol === 'https:');
  } catch {
    // cookies blocked: the choice just does not persist
  }
}

/** Reads the two old keys defensively. null when there is nothing usable. */
function readOldKeys(): NavState | null {
  try {
    const rawExpanded = window.localStorage.getItem(OLD_EXPANDED_KEY);
    const rawSections = window.localStorage.getItem(OLD_SECTIONS_KEY);
    let found = false;
    let expanded = true;
    let closed: string[] = [];
    if (rawExpanded !== null) {
      try {
        const v: unknown = JSON.parse(rawExpanded);
        if (typeof v === 'boolean') {
          expanded = v;
          found = true;
        }
      } catch {
        // ignore invalid stored value
      }
    }
    if (rawSections !== null) {
      try {
        const v: unknown = JSON.parse(rawSections);
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          closed = Object.entries(v as Record<string, unknown>)
            .filter(([label, open]) => open === false && label.length <= 60)
            .map(([label]) => label)
            .slice(0, 12);
          found = true;
        }
      } catch {
        // ignore invalid stored value
      }
    }
    return found ? { expanded, closed } : null;
  } catch {
    return null;
  }
}

function removeOldKeys() {
  try {
    window.localStorage.removeItem(OLD_EXPANDED_KEY);
    window.localStorage.removeItem(OLD_SECTIONS_KEY);
  } catch {
    // ignore
  }
}

export function SidebarProvider({
  children,
  initialNav = null,
  persist = true,
}: {
  children: ReactNode;
  /** The saved choice the server read from the cookie; null when there is none. */
  initialNav?: NavState | null;
  /** false: never write the cookie (the site editor pins its own form). */
  persist?: boolean;
}) {
  const [expanded, setExpanded] = useState(initialNav?.expanded ?? true);
  const [closed, setClosed] = useState<string[]>(initialNav?.closed ?? []);
  const [mobileOpen, setMobileOpen] = useState(false);

  // One-time move from the two localStorage keys, only when there is no cookie.
  // After mount, so that one load may flicker; the server never sees localStorage.
  useEffect(() => {
    if (!persist || initialNav !== null) return;
    const old = readOldKeys();
    if (old) {
      writeCookie(old);
      setExpanded(old.expanded);
      setClosed(old.closed);
    }
    removeOldKeys();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mount
  }, []);

  // Rewritten on every mount and every change: Safari expires a script-written
  // cookie after 7 days, so a hard load refreshes it.
  useEffect(() => {
    if (!persist) return;
    writeCookie({ expanded, closed });
  }, [persist, expanded, closed]);

  const toggleExpanded = useCallback(() => setExpanded((prev) => !prev), []);
  const isGroupClosed = useCallback((label: string) => closed.includes(label), [closed]);
  const toggleGroup = useCallback((label: string) => {
    setClosed((prev) => (prev.includes(label) ? prev.filter((l) => l !== label) : [...prev, label]));
  }, []);

  return (
    <SidebarContext.Provider
      value={{ expanded, toggleExpanded, mobileOpen, setMobileOpen, isGroupClosed, toggleGroup }}
    >
      {children}
    </SidebarContext.Provider>
  );
}

export function useSidebar(): SidebarContextValue {
  const ctx = useContext(SidebarContext);
  if (!ctx) {
    throw new Error('useSidebar must be used within a SidebarProvider');
  }
  return ctx;
}
