import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { resetGlobalRateLimiter } from '../../src/lib/middleware/rate-limiter';

const { createMiddlewareClientMock } = vi.hoisted(() => ({
  createMiddlewareClientMock: vi.fn(),
}));

vi.mock('@propertypro/db/supabase/middleware', () => ({
  createMiddlewareClient: createMiddlewareClientMock,
}));

import { middleware } from '../../src/middleware';

const SECRET_SLUG = 'slugSECRET0123456789abcdef';

function signRequest(method: string): NextRequest {
  return new NextRequest(`http://localhost:3000/api/v1/esign/sign/sub-ext-1/${SECRET_SLUG}`, {
    method,
    headers: { host: 'localhost:3000', 'x-real-ip': '203.0.113.9' },
  });
}

describe('e-sign signing 429 log line', () => {
  beforeEach(() => {
    resetGlobalRateLimiter();
    createMiddlewareClientMock.mockImplementation(async () => ({
      supabase: { auth: { getUser: vi.fn() } },
      response: NextResponse.next(),
      user: null,
      authChecked: false,
    }));
  });

  afterEach(() => {
    resetGlobalRateLimiter();
    vi.restoreAllMocks();
  });

  it('logs the category and never the link, for writes and for page loads', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    for (let i = 0; i < 30; i++) await middleware(signRequest('POST'));
    expect((await middleware(signRequest('POST'))).status).toBe(429);

    for (let i = 0; i < 60; i++) await middleware(signRequest('GET'));
    expect((await middleware(signRequest('GET'))).status).toBe(429);

    const lines = warn.mock.calls.map((call) => String(call[0])).filter((line) => line.includes('[rate-limit]'));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('esign-sign');
    expect(lines[1]).toContain('esign-sign-read');
    for (const line of lines) {
      expect(line).not.toContain(SECRET_SLUG);
      expect(line).not.toContain('sub-ext-1');
    }
  });
});
