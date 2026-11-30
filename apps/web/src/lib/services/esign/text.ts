/**
 * What a signer typed, as it is kept and drawn: invisible characters removed
 * (zero-width spaces, control codes), runs of white space collapsed to one
 * space, the ends trimmed. A value with nothing visible left is empty, so a
 * required field cannot be satisfied with characters nobody can see.
 */
export function cleanSignerText(value: string): string {
  return value
    .replace(/[\p{Cf}\p{Cc}]/gu, (char) => (/\s/u.test(char) ? ' ' : ''))
    .replace(/\s+/g, ' ')
    .trim();
}

/** The most of a browser's user-agent string kept on a record; whoever holds a link sends it. */
export const MAX_USER_AGENT_CHARS = 300;

/** A user-agent string cut to `MAX_USER_AGENT_CHARS` characters, never in the middle of one. */
export function clipUserAgent(value: string): string {
  return value.length <= MAX_USER_AGENT_CHARS
    ? value
    : Array.from(value).slice(0, MAX_USER_AGENT_CHARS).join('');
}
