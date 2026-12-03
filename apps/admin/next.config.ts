import type { NextConfig } from 'next';
// Sentry v11 moved the build wrapper to its own entry point.
import { withSentryConfig } from '@sentry/nextjs/config';

const nextConfig: NextConfig = {
  // The dev server's own folder (see apps/web/next.config.ts).
  distDir: process.env.NODE_ENV === 'development' ? '.next/cache/dev' : '.next',
  // Lint runs in the dedicated CI lint job (`pnpm lint`). Without this flag,
  // the presence of eslint.config.mjs re-arms Next's build-time lint pass,
  // slowing every build and turning error-severity findings into a second,
  // unintended deploy gate inside `vercel build --prod`.
  eslint: { ignoreDuringBuilds: true },
  // Drop `X-Powered-By: Next.js`: it advertises the framework to scanners.
  poweredByHeader: false,
  // Keep server source maps out of the functions (see apps/web/next.config.ts).
  outputFileTracingExcludes: { '*': ['./.next/server/**/*.map'] },
  transpilePackages: [
    '@propertypro/db',
    '@propertypro/email',
    '@propertypro/shared',
    '@propertypro/ui',
    '@propertypro/theme',
    '@propertypro/tokens',
  ],
  experimental: {
    // Tree-shake barrel imports from the workspace packages (lucide-react
    // et al. are already in Next 15.5's built-in default list).
    optimizePackageImports: ['@propertypro/ui', '@propertypro/shared'],
  },
  env: {
    NEXT_PUBLIC_APP_ROLE: 'admin',
  },
};

export default withSentryConfig(nextConfig, {
  // Silence plugin output when no auth token is present (no uploads will happen anyway)
  silent: !process.env.SENTRY_AUTH_TOKEN,
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT_ADMIN ?? process.env.SENTRY_PROJECT,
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
