import path from "node:path";
import type { NextConfig } from "next";
// Sentry v11 moved the build wrapper to its own entry point.
import { withSentryConfig } from "@sentry/nextjs/config";

const nextConfig: NextConfig = {
  // The dev server gets its own folder, so a build in the same worktree (local CI
  // runs one after every push) never empties a folder the dev server is writing to.
  // Next 15.5.29 retries such a delete forever: one build hung for 31 hours. It must
  // stay inside `.next/cache`, the one folder `next build` does not empty.
  distDir: process.env.NODE_ENV === "development" ? ".next/cache/dev" : ".next",
  // Point to monorepo root so Next.js doesn't pick up ~/package-lock.json
  outputFileTracingRoot: path.join(__dirname, "../../"),
  // Lint runs in the dedicated CI lint job (`pnpm lint`). Without this flag,
  // the presence of eslint.config.mjs re-arms Next's build-time lint pass,
  // slowing every build and turning error-severity findings into a second,
  // unintended deploy gate inside `vercel build --prod`.
  eslint: { ignoreDuringBuilds: true },
  // Drop `X-Powered-By: Next.js`: it advertises the framework to scanners.
  poweredByHeader: false,
  // Tenant subdomain Playwright (localtest.me) fetches /_next/* from a different
  // dev host than the document; Next 15 requires this allowlist in development.
  allowedDevOrigins: [
    "http://localtest.me:3002",
    "http://sunset-condos.localtest.me:3002",
    "http://palm-shores-hoa.localtest.me:3002",
    "http://*.localtest.me:3002",
  ],
  // Server-only packages that must not be bundled by webpack:
  //   - puppeteer-core / @sparticuz/chromium: the package resolves its
  //     Brotli binaries by path RELATIVE TO ITS OWN INSTALL DIR, so webpack
  //     must not bundle it — a bundled copy relativizes that path into
  //     `.next/...` where bin/chromium.br does not exist. (Chromium also
  //     cannot run on edge; the publish route exports runtime='nodejs'.)
  //   - isomorphic-dompurify / jsdom: jsdom creates its window AT MODULE
  //     LOAD and reads `default-stylesheet.css` from the installed
  //     package dir. When webpack bundles jsdom, that CSS asset gets
  //     relativized to `.next/...` where it does not exist, and any
  //     server route that imports the sanitizer fails page-data
  //     collection. Externalizing keeps jsdom resolved against real
  //     node_modules at runtime.
  serverExternalPackages: [
    "puppeteer-core",
    "@sparticuz/chromium",
    "isomorphic-dompurify",
    "jsdom",
  ],
  // Ship Chromium's Brotli binaries with the publish route. From v149 the
  // package is ESM-only and finds bin/ via `import.meta.url`, which nft does
  // not follow, so without this the route deploys WITHOUT a browser (traced
  // 16.7 MB instead of ~88). Resolve the real store path the way the package
  // resolves itself: a glob through the apps/web/node_modules symlink would
  // put the files where the code never looks, and a version wildcard would
  // also ship any stale copy left in a local store.
  outputFileTracingIncludes: {
    // The e-sign flattener reads this font with fs at runtime, which the file
    // tracer cannot see. Every route that can finalize a signed PDF needs it.
    "/api/v1/esign/sign/[submissionExternalId]/[slug]": ["./assets/fonts/*"],
    "/api/v1/esign/submissions/[id]/finalize": ["./assets/fonts/*"],
    // Starter forms are drawn with the same font, on send and on preview.
    "/api/v1/esign/submissions": ["./assets/fonts/*"],
    "/api/v1/esign/starters/[key]/preview": ["./assets/fonts/*"],
    "/api/v1/documents/drafts/[id]/publish": [
      path.relative(
        __dirname,
        path.join(path.dirname(require.resolve("@sparticuz/chromium")), "..", "bin", "*.br"),
      ),
    ],
  },
  // Keep server source maps out of the functions. Sentry's plugin deletes the
  // browser maps after upload but not the server ones, and the file tracer ships
  // whatever sits beside a chunk: 94 MB of maps in every deploy.
  outputFileTracingExcludes: { "*": ["./.next/server/**/*.map"] },
  transpilePackages: [
    "@propertypro/ui",
    "@propertypro/shared",
    "@propertypro/db",
    "@propertypro/email",
    "@propertypro/theme",
    "@propertypro/tokens",
  ],
  experimental: {
    // Tree-shake barrel imports from the workspace packages so importing one
    // component doesn't pull the whole barrel into every route chunk.
    // (lucide-react, date-fns, and recharts are already in Next 15.5's
    // built-in default list — do not re-add them here.)
    optimizePackageImports: ["@propertypro/ui", "@propertypro/shared"],
    // No `staleTimes.dynamic` on purpose. Back/forward is cached anyway; a
    // stale time only adds reuse on re-click, and every domain mutation goes
    // through an API route, which never clears the router cache. The dashboard
    // (server-rendered meetings, announcements, signers, violations,
    // maintenance) would show stale data for that window after any change.
    // Add it only together with a router.refresh() after mutations.
  },
  env: {
    NEXT_PUBLIC_APP_ROLE: "web",
    // Every read is `=== 'true'`, so this mapping changes no build's behaviour; it
    // only lets webpack fold the check where the variable is unset (CI, local).
    // Next inlines a NEXT_PUBLIC_ variable only when it is set, so unset leaves the
    // check to runtime. The read must also stay inline at each use: an imported
    // constant does not fold across modules. Production sets it in Vercel and was
    // already inlined. Unset, the check and both branches survived in ~40
    // first-load chunks.
    NEXT_PUBLIC_HELP_DOCS_MODAL_ENABLED:
      process.env.NEXT_PUBLIC_HELP_DOCS_MODAL_ENABLED === "true" ? "true" : "false",
  },
  async headers() {
    // These answers carry a signing link, or a document opened with one. Nothing
    // between the signer and us may keep a copy.
    return [
      {
        source: '/api/v1/esign/:path*',
        headers: [{ key: 'Cache-Control', value: 'private, no-store' }],
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/login",
        destination: "/auth/login",
        permanent: true,
      },
      // The legal pages live under /legal, but people type the short form. On
      // the apex host, middleware reads any unknown one-segment path as a
      // retired community slug and 308s `/terms` to `terms.<root>`, a subdomain
      // no community owns ("Community not found"). Config redirects run before
      // middleware, so these win.
      ...(["terms", "privacy", "accessibility"] as const).map((page) => ({
        source: `/${page}`,
        destination: `/legal/${page}`,
        permanent: true,
      })),
    ];
  },
};

export default withSentryConfig(nextConfig, {
  // Silence plugin output when no auth token is present (no uploads will happen anyway)
  silent: !process.env.SENTRY_AUTH_TOKEN,
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,

  // Disable Sentry telemetry
  telemetry: false,

  // Only upload source maps when auth token is present
  sourcemaps: {
    disable: !process.env.SENTRY_AUTH_TOKEN,
  },

  // Upload maps for the shared chunks too. The default covers only the per-page
  // ones, and most of a page's JavaScript is in shared chunks.
  widenClientFileUpload: true,

  // Automatically tree-shake Sentry logger in production
  webpack: {
    treeshake: {
      removeDebugLogging: true,
    },
  },
});
