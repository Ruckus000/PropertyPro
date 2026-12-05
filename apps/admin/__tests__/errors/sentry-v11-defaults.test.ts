/**
 * Sentry v11 changed two defaults that undo the console's scrubbing without any
 * error: an unset `dataCollection` collects everything (user IP, cookies, request
 * bodies, bound query values), and span streaming never calls
 * `beforeSendTransaction`. Every admin init must pin both back to v10. The
 * shared options live in @propertypro/shared/observability (data-collection.ts);
 * this asserts that each admin init actually spreads them.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const mockInit = vi.fn();

vi.mock('@sentry/nextjs', () => ({
  init: mockInit,
  captureRouterTransitionStart: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

function expectV10Defaults(config: Record<string, unknown>) {
  expect(config['traceLifecycle']).toBe('static');
  expect(config['attachStacktrace']).toBe(false);
  expect(config['dataCollection']).toMatchObject({
    userInfo: false,
    cookies: false,
    httpBodies: [],
    databaseQueryData: false,
    queues: false,
    genAI: { inputs: false, outputs: false },
  });
}

describe('admin Sentry inits pin the v10 defaults', () => {
  for (const configPath of ['@/sentry.server.config', '@/sentry.edge.config'] as const) {
    it(`${configPath}`, async () => {
      vi.stubEnv('SENTRY_DSN', 'https://test@sentry.io/123');
      vi.resetModules();
      await import(configPath);

      expect(mockInit).toHaveBeenCalledOnce();
      expectV10Defaults(mockInit.mock.calls[0]?.[0] as Record<string, unknown>);
    });
  }

  it('the browser init', async () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'https://public@sentry.io/456');
    vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', 'production');
    vi.resetModules();
    await import('@/instrumentation-client');
    await vi.dynamicImportSettled();
    await vi.waitFor(() => expect(mockInit).toHaveBeenCalledOnce());

    expectV10Defaults(mockInit.mock.calls[0]?.[0] as Record<string, unknown>);
  });
});
