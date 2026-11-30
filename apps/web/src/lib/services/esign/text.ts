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
