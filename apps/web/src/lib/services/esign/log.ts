/**
 * E-sign service: how a failure is logged. The line names the kind of failure
 * (`error.name`) and nothing else: a mail provider's or a database's message can
 * carry an address, a link or a key, and the log outlives the request.
 */
export function logFailure(message: string, error: unknown): void {
  const errorName = error instanceof Error ? error.name : typeof error;
  console.error(message, { errorName }); // log-redact:exempt — logs the error's class name, never its message
}
