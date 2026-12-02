/**
 * Distributed rate limiter — configuration and DEGRADATION behaviour.
 *
 * The degradation contract is the security-relevant part and the reason this
 * file exists: when Redis is unreachable the limiter must fall back to the
 * in-memory counter, NOT allow the request. Failing fully open would turn a
 * Redis blip into "brute-force protection is off" — the exact property the
 * distributed tier was added to provide.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { captureMessageMock } = vi.hoisted(() => ({ captureMessageMock: vi.fn() }));
vi.mock('@sentry/nextjs', () => ({ captureMessage: captureMessageMock }));

const ENV_KEYS = ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'] as const;
const savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  vi.resetModules();
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  vi.doUnmock('@upstash/ratelimit');
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.resetModules();
  vi.restoreAllMocks();
  captureMessageMock.mockReset();
});

function clearUpstashEnv(): void {
  for (const k of ENV_KEYS) delete process.env[k];
}

function setUpstashEnv(): void {
  process.env.UPSTASH_REDIS_REST_URL = 'https://example.upstash.io';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';
}

describe('isDistributedLimiterConfigured', () => {
  it('is false when either env var is missing', async () => {
    clearUpstashEnv();
    const mod = await import('../../src/lib/middleware/distributed-rate-limiter');
    expect(mod.isDistributedLimiterConfigured()).toBe(false);

    process.env.UPSTASH_REDIS_REST_URL = 'https://example.upstash.io';
    expect(mod.isDistributedLimiterConfigured()).toBe(false);
  });

  it('is true only when both are present', async () => {
    setUpstashEnv();
    const mod = await import('../../src/lib/middleware/distributed-rate-limiter');
    expect(mod.isDistributedLimiterConfigured()).toBe(true);
  });

  it('treats whitespace-only values as unset', async () => {
    process.env.UPSTASH_REDIS_REST_URL = '   ';
    process.env.UPSTASH_REDIS_REST_TOKEN = '   ';
    const mod = await import('../../src/lib/middleware/distributed-rate-limiter');
    expect(mod.isDistributedLimiterConfigured()).toBe(false);
  });
});

describe('checkDistributedRateLimit', () => {
  it('returns null when Redis is not configured', async () => {
    clearUpstashEnv();
    const mod = await import('../../src/lib/middleware/distributed-rate-limiter');
    expect(await mod.checkDistributedRateLimit('k', 10, 60_000)).toBeNull();
  });

  it('returns null (not a verdict) when Redis throws', async () => {
    setUpstashEnv();
    vi.doMock('@upstash/ratelimit', () => ({
      Ratelimit: class {
        static slidingWindow() {
          return {};
        }
        limit() {
          return Promise.reject(new Error('ECONNREFUSED'));
        }
      },
    }));
    const mod = await import('../../src/lib/middleware/distributed-rate-limiter');
    // null is the signal to degrade. If this ever returned {allowed: true} a
    // Redis outage would silently disable the auth-tier limit.
    expect(await mod.checkDistributedRateLimit('k', 10, 60_000)).toBeNull();
  });

  it('maps an Upstash verdict onto the shared RateLimitResult shape', async () => {
    setUpstashEnv();
    const reset = Date.now() + 30_000;
    vi.doMock('@upstash/ratelimit', () => ({
      Ratelimit: class {
        static slidingWindow() {
          return {};
        }
        limit() {
          return Promise.resolve({ success: false, remaining: 0, reset });
        }
      },
    }));
    const mod = await import('../../src/lib/middleware/distributed-rate-limiter');
    const result = await mod.checkDistributedRateLimit('k', 10, 60_000);

    expect(result).not.toBeNull();
    expect(result!.allowed).toBe(false);
    expect(result!.limit).toBe(10);
    expect(result!.remaining).toBe(0);
    // Seconds, rounded up, floored at 1 — matching the in-memory limiter so the
    // Retry-After a client sees does not change shape when Redis drops out.
    expect(result!.retryAfter).toBeGreaterThanOrEqual(1);
    expect(Number.isInteger(result!.retryAfter)).toBe(true);
  });
});

describe('checkDistributedRateLimit — weighted (email cap)', () => {
  it('passes the weight to Upstash as `rate`, and nothing extra for weight 1', async () => {
    setUpstashEnv();
    const calls: unknown[][] = [];
    vi.doMock('@upstash/ratelimit', () => ({
      Ratelimit: class {
        static slidingWindow() {
          return {};
        }
        limit(...args: unknown[]) {
          calls.push(args);
          return Promise.resolve({ success: true, remaining: 40, reset: Date.now() });
        }
      },
    }));
    const mod = await import('../../src/lib/middleware/distributed-rate-limiter');
    await mod.checkDistributedRateLimit('k', 100, 60_000, 60);
    await mod.checkDistributedRateLimit('k', 100, 60_000);
    expect(calls).toEqual([['k', { rate: 60 }], ['k']]);
  });
});

describe('checkRateLimit degradation', () => {
  it('still enforces the auth tier in-memory when Redis is unavailable', async () => {
    clearUpstashEnv();
    const { checkRateLimit } = await import(
      '../../src/lib/middleware/rate-limit-config'
    );

    const make = () =>
      new NextRequest('http://localhost:3000/auth/login', {
        method: 'POST',
        headers: { 'x-real-ip': '203.0.113.9' },
      });

    for (let i = 0; i < 10; i++) {
      expect((await checkRateLimit(make(), null))!.allowed).toBe(true);
    }
    // The 11th must be refused. Without the in-memory fallback this would be
    // `true` forever and the tier would be decorative.
    const blocked = await checkRateLimit(make(), null);
    expect(blocked!.allowed).toBe(false);
    expect(blocked!.category).toBe('auth');
  });
});

/**
 * These run the REAL `@upstash/*` clients over a stubbed `fetch`: the defects
 * they pin were the clients' own defaults, which a mocked client cannot show.
 * Under those defaults an unreachable Redis added 4.3s to every login page.
 */
describe('a Redis that is down costs the visitor nothing', () => {
  const loginRequest = () =>
    new NextRequest('http://localhost:3000/auth/login', {
      headers: { 'x-real-ip': '203.0.113.9' },
    });

  beforeEach(() => {
    setUpstashEnv();
    vi.useFakeTimers();
  });

  it('gives up on an unreachable host without a backoff wait', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    vi.stubGlobal('fetch', fetchMock);
    const mod = await import('../../src/lib/middleware/distributed-rate-limiter');

    const startedAt = Date.now();
    const pending = mod.checkDistributedRateLimit('k', 10, 60_000);
    await vi.runAllTimersAsync();

    expect(await pending).toBeNull();
    // Fake clock: anything above 0 is a timer the caller had to sit through.
    expect(Date.now() - startedAt).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('answers null, not `allowed`, within a second when the host hangs', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const mod = await import('../../src/lib/middleware/distributed-rate-limiter');

    const settled = vi.fn();
    void mod.checkDistributedRateLimit('k', 10, 60_000).then(settled);
    await vi.advanceTimersByTimeAsync(1000);

    // Upstash resolves a timeout as `success: true`. Passed through, that is a
    // hung Redis switching the login limit off.
    expect(settled).toHaveBeenCalledWith(null);
  });

  it.each([
    ['unreachable', () => Promise.reject(new TypeError('fetch failed'))],
    ['hung', () => new Promise(() => {})],
  ])('still refuses the 11th login when Redis is %s', async (_label, fetchImpl) => {
    vi.stubGlobal('fetch', vi.fn(fetchImpl));
    const { checkRateLimit } = await import('../../src/lib/middleware/rate-limit-config');

    const allowed: boolean[] = [];
    for (let i = 0; i < 11; i++) {
      const pending = checkRateLimit(loginRequest(), null);
      await vi.advanceTimersByTimeAsync(1000);
      allowed.push((await pending)!.allowed);
    }
    expect(allowed).toEqual([...Array(10).fill(true), false]);
  });

  it('reports the outage once per interval, without the key or the token', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    const mod = await import('../../src/lib/middleware/distributed-rate-limiter');
    const check = async () => {
      const pending = mod.checkDistributedRateLimit('rl:auth:ip:203.0.113.9', 10, 60_000);
      await vi.runAllTimersAsync();
      await pending;
    };

    await check();
    await check();
    expect(captureMessageMock).toHaveBeenCalledTimes(1);
    expect(captureMessageMock).toHaveBeenCalledWith('rate_limit_redis_unavailable', {
      level: 'error',
      extra: { reason: 'TypeError' },
    });

    await vi.advanceTimersByTimeAsync(mod.OUTAGE_REPORT_INTERVAL_MS);
    await check();
    expect(captureMessageMock).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(captureMessageMock.mock.calls)).not.toMatch(/203\.0\.113\.9|test-token/);
  });

  it.each(['[SENSITIVE]', 'example.upstash.io'])(
    'degrades and reports instead of throwing when the URL is %s',
    async (url) => {
      // `new Redis()` throws on these, in middleware, in front of every login.
      process.env.UPSTASH_REDIS_REST_URL = url;
      const mod = await import('../../src/lib/middleware/distributed-rate-limiter');
      await expect(mod.checkDistributedRateLimit('k', 10, 60_000)).resolves.toBeNull();
      expect(captureMessageMock).toHaveBeenCalledTimes(1);
    },
  );

  it('says nothing when Redis is simply not configured', async () => {
    clearUpstashEnv();
    const mod = await import('../../src/lib/middleware/distributed-rate-limiter');
    await mod.checkDistributedRateLimit('k', 10, 60_000);
    expect(captureMessageMock).not.toHaveBeenCalled();
  });
});
