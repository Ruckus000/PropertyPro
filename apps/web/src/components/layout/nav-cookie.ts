/**
 * The saved sidebar choice, kept in a cookie so the server can render the right
 * form on the first paint (no flicker). Import-free on purpose: this file ships in
 * the shell chunk and is read by the server layout.
 *
 * The value is a small JSON object, URL-encoded on write. Anything unreadable
 * parses to null, which callers treat as "expanded, nothing folded".
 */
export const NAV_COOKIE = 'pp_nav';

export interface NavState {
  expanded: boolean;
  /** Labels of the folded groups. */
  closed: string[];
}

const MAX_LENGTH = 1024;
const MAX_LABELS = 12;
const MAX_LABEL_LENGTH = 60;
const MAX_AGE_SECONDS = 31_536_000;

/** null = absent or unreadable. Never throws. */
export function parseNavCookie(raw: string | undefined): NavState | null {
  if (typeof raw !== 'string' || raw === '' || raw.length > MAX_LENGTH) return null;
  try {
    // Next hands a layout the decoded value; document.cookie carries the encoded one.
    const text = raw.startsWith('{') ? raw : decodeURIComponent(raw);
    if (text.length > MAX_LENGTH) return null;
    const value: unknown = JSON.parse(text);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
    const { expanded, closed } = value as { expanded?: unknown; closed?: unknown };
    if (typeof expanded !== 'boolean' || !Array.isArray(closed) || closed.length > MAX_LABELS) {
      return null;
    }
    const labels: string[] = [];
    for (const label of closed) {
      if (typeof label !== 'string' || label.length > MAX_LABEL_LENGTH) return null;
      labels.push(label);
    }
    return { expanded, closed: labels };
  } catch {
    return null;
  }
}

/** The full `document.cookie` assignment string. */
export function serializeNavCookie(state: NavState, secure: boolean): string {
  const safe: NavState = {
    expanded: state.expanded,
    closed: state.closed.filter((l) => l.length <= MAX_LABEL_LENGTH).slice(0, MAX_LABELS),
  };
  return (
    `${NAV_COOKIE}=${encodeURIComponent(JSON.stringify(safe))}` +
    `; Path=/; Max-Age=${MAX_AGE_SECONDS}; SameSite=Lax${secure ? '; Secure' : ''}`
  );
}
