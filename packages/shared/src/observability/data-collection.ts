/**
 * What the Sentry SDK may collect, for every init in both apps (server, edge,
 * browser).
 *
 * WHY THIS EXISTS. Sentry v11 replaced `sendDefaultPii` with `dataCollection`,
 * and flipped the default: no config here ever set `sendDefaultPii`, which in v10
 * meant "restrictive", but an unset `dataCollection` in v11 means "collect
 * everything" — user IP and identity, cookies, every request and response body,
 * bound database query values, queue arguments. Upgrading without this object
 * would have widened collection silently while every test stayed green.
 *
 * These values are the v10 `sendDefaultPii: false` baseline from Sentry's v10→v11
 * migration guide (Data Collection section), with one deliberate difference:
 * `httpBodies` is `[]` (no body is collected at all), where v10 kept only body
 * sizes. `scrubServerEvent` still deletes `event.request.data` as a second line.
 *
 * Header `deny` terms match case-insensitively as substrings of the header name
 * (`@sentry/core` `cacheOrigin.js`), so `-ip` drops `x-real-ip` and
 * `cf-connecting-ip`, and `forwarded` drops `x-forwarded-for`.
 *
 * Typed structurally, not as `@sentry/core`'s `DataCollection`: this package does
 * not depend on Sentry. Each app's `Sentry.init` call type-checks it against the
 * real type. A function so each init gets its own arrays.
 */
const IP_AND_IDENTITY_HEADERS = ['forwarded', '-ip', 'remote-', 'via', '-user'];

export function sentryDataCollection() {
  return {
    userInfo: false,
    cookies: false,
    httpHeaders: {
      request: { deny: [...IP_AND_IDENTITY_HEADERS] },
      response: { deny: [...IP_AND_IDENTITY_HEADERS] },
    },
    httpBodies: [] as never[],
    urlQueryParams: true,
    graphQL: { document: false, variables: false },
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
    databaseQueryData: false,
    queues: false,
    stackFrameVariables: true,
    // v10 default; v11 lowered it to 5.
    frameContextLines: 7,
  };
}

/**
 * The trace and grouping options that keep v10 behaviour, shared by every init.
 *
 * `traceLifecycle: 'static'`: v11 streams spans by default, and under streaming
 * `beforeSendTransaction` is never called. That hook is where both scrubbers
 * (`scrubServerEvent`, `scrubBrowserEvent`) clean the `request.url`, headers and
 * breadcrumbs of sampled transactions, so streaming would ship them unscrubbed.
 * ponytail: static lifecycle keeps the transaction model and its hook.
 * Trigger: upgrading to Sentry v12, which removes `beforeSendTransaction`; the
 * scrubbers then have to move to `beforeSendSpan` (span attributes, not events).
 *
 * `attachStacktrace: false`: v11 turned it on, which adds a synthetic stack to
 * every `captureMessage` and regroups existing issues.
 */
export function sentryLifecycleOptions() {
  return {
    traceLifecycle: 'static' as const,
    attachStacktrace: false,
  };
}
