/**
 * True only for `scheme://[user[:password]@]127.0.0.1|localhost[:port][/name]`, spelled plainly.
 *
 * A whole-string pattern, not `new URL()`: postgres.js has its own parser, and the two disagree.
 * For `postgres://x@evil.example,y@127.0.0.1/db` URL says 127.0.0.1 and the driver dials evil.example.
 * So no commas, percent-escapes, second `@` or query string, which the driver reads options from.
 */
export function isLoopback(value: string | undefined, protocols: readonly string[]): boolean {
  const match = /^([a-z]+:)\/\/(?:[\w.-]+(?::[\w.-]+)?@)?(?:127\.0\.0\.1|localhost)(?::\d{1,5})?(?:\/[\w-]*)?$/.exec(value ?? '');
  return match !== null && protocols.includes(match[1] ?? '');
}
