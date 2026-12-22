import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  createAdminClientMock,
  generateLinkMock,
  createServerClientMock,
  verifyOtpMock,
  cookiesMock,
  findUserCommunitiesUnscopedMock,
} = vi.hoisted(() => {
  const generateLinkMock = vi.fn();
  const createAdminClientMock = vi.fn(() => ({
    auth: {
      admin: {
        generateLink: generateLinkMock,
      },
    },
  }));

  const verifyOtpMock = vi.fn();
  const createServerClientMock = vi.fn(() => ({
    auth: {
      verifyOtp: verifyOtpMock,
    },
  }));

  const cookiesMock = vi.fn(async () => ({
    getAll: vi.fn(() => []),
    set: vi.fn(),
  }));

  const findUserCommunitiesUnscopedMock = vi.fn();

  return {
    createAdminClientMock,
    generateLinkMock,
    createServerClientMock,
    verifyOtpMock,
    cookiesMock,
    findUserCommunitiesUnscopedMock,
  };
});

vi.mock('@propertypro/db/supabase/admin', () => ({
  createAdminClient: createAdminClientMock,
}));

vi.mock('@propertypro/db/supabase/cookie-config', () => ({
  getCookieOptions: vi.fn(() => ({})),
}));

vi.mock('@propertypro/db/unsafe', () => ({
  findUserCommunitiesUnscoped: findUserCommunitiesUnscopedMock,
}));

vi.mock('@supabase/ssr', () => ({
  createServerClient: createServerClientMock,
}));

vi.mock('next/headers', () => ({
  cookies: cookiesMock,
}));

import { GET } from '@/app/dev/agent-login/route';

function makeRequest(url: string, accept = 'application/json'): Request {
  return new Request(url, {
    method: 'GET',
    headers: { accept },
  });
}

describe('dev agent-login route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NODE_ENV', 'development');
    // MUST be a loopback host. This route mints real auth sessions against
    // whatever GoTrue `NEXT_PUBLIC_SUPABASE_URL` names, so it refuses any
    // non-loopback target — `NODE_ENV` says how the process was started, not
    // which project it talks to. The old fixture here was
    // `https://test.supabase.co`, which is exactly the shape the gate exists to
    // block, so these cases 403'd the moment the gate landed.
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321');
    // Also stubbed, and for the same reason: the gate now requires BOTH
    // backends to be loopback, because this route reads through `DATABASE_URL`
    // as well (`findUserCommunitiesUnscoped`). Stubbed explicitly rather than
    // inherited from the runner's env so the happy path does not silently
    // depend on how the suite was invoked.
    vi.stubEnv('DATABASE_URL', 'postgresql://postgres:postgres@127.0.0.1:5432/propertypro_test');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://getpropertypro.com');

    generateLinkMock.mockResolvedValue({
      data: {
        properties: {
          hashed_token: 'hashed-token',
        },
      },
      error: null,
    });

    verifyOtpMock.mockResolvedValue({
      data: {
        user: {
          id: 'pm-user-1',
          email: 'pm.admin@sunset.local',
        },
      },
      error: null,
    });

    findUserCommunitiesUnscopedMock.mockResolvedValue([
      {
        communityId: 42,
        communityName: 'Sunset Condos',
        slug: 'sunset-condos',
        communityType: 'condo_718',
        role: 'pm_admin',
      },
    ]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns the PM dashboard communities portal in JSON mode', async () => {
    const response = await GET(
      makeRequest('http://localhost:3000/dev/agent-login?as=pm_admin', 'application/json'),
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.portal).toBe('/pm/dashboard/communities');
    expect(body.hint).toContain('/pm/dashboard/communities');
  });

  it('signs in apt_tenant as the seeded apartment tenant', async () => {
    const response = await GET(
      makeRequest('http://localhost:3000/dev/agent-login?as=apt_tenant', 'application/json'),
    );

    expect(response.status).toBe(200);
    expect(generateLinkMock).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'tenant.apt101@sunsetridge.local' }),
    );
  });

  it('logs in an @agent.local fixture and uses its membership role', async () => {
    verifyOtpMock.mockResolvedValueOnce({
      data: { user: { id: 'fixture-user-1', email: 'resident@agent.local' } },
      error: null,
    });
    findUserCommunitiesUnscopedMock.mockResolvedValueOnce([
      {
        communityId: 7,
        communityName: 'Agent Review',
        slug: 'agent-review',
        communityType: 'hoa_720',
        role: 'resident',
      },
    ]);

    const response = await GET(
      makeRequest('http://localhost:3000/dev/agent-login?email=resident@agent.local&communityId=7'),
    );

    expect(response.status).toBe(200);
    expect((await response.json()).portal).toBe('/mobile?communityId=7');
  });

  it.each([
    '/dev/agent-login?email=resident@example.com',
    '/dev/agent-login?as=owner&email=resident@agent.local',
    '/dev/agent-login',
  ])('rejects invalid fixture selector %s before minting a session', async (path) => {
    const response = await GET(makeRequest(`http://localhost:3000${path}`));

    expect(response.status).toBe(400);
    expect(generateLinkMock).not.toHaveBeenCalled();
  });

  it('rejects a communityId that is not one of the fixture user memberships', async () => {
    const response = await GET(
      makeRequest('http://localhost:3000/dev/agent-login?email=resident@agent.local&communityId=999'),
    );

    expect(response.status).toBe(400);
  });

  /**
   * The gate itself, at the route level. `packages/shared`'s `loopback.test.ts`
   * proves the PREDICATE; nothing proved this ROUTE consults it until now —
   * and the two cases above were, by accident, the only evidence it did. Fixing
   * their fixture without adding these would have deleted that coverage.
   *
   * Why it matters concretely: on 2026-09-10 a `pnpm dev` in a worktree whose
   * `.env.local` names production reached this route's admin sibling and put a
   * real `super_admin` row in the production project.
   */
  it('refuses when NEXT_PUBLIC_SUPABASE_URL names a remote project', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://vbqobyagjzvlfpfozvmx.supabase.co');

    const response = await GET(
      makeRequest('http://localhost:3000/dev/agent-login?as=pm_admin', 'application/json'),
    );

    expect(response.status).toBe(403);
    // It must refuse BEFORE reaching GoTrue, not after — a refusal that still
    // called `generateLink` would already have touched the remote project.
    expect(generateLinkMock).not.toHaveBeenCalled();
  });

  it('refuses when DATABASE_URL names a remote database, even with a local Supabase', async () => {
    // The half-redirected env: `supabase start` exports a loopback Supabase URL
    // while `.env.local`'s `DATABASE_URL` still names production. This route's
    // `findUserCommunitiesUnscoped` read goes over `DATABASE_URL`, and
    // `dev/reset-onboarding`'s INSERT does too — so a Supabase-only gate passes
    // here and touches prod.
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321');
    vi.stubEnv(
      'DATABASE_URL',
      'postgresql://postgres@db.vbqobyagjzvlfpfozvmx.supabase.co:5432/postgres',
    );

    const response = await GET(
      makeRequest('http://localhost:3000/dev/agent-login?as=pm_admin', 'application/json'),
    );

    expect(response.status).toBe(403);
    expect(await response.text()).toContain('DATABASE_URL');
    expect(generateLinkMock).not.toHaveBeenCalled();
    expect(findUserCommunitiesUnscopedMock).not.toHaveBeenCalled();
  });

  it('treats an absent DATABASE_URL as NOT local', async () => {
    vi.stubEnv('DATABASE_URL', '');

    const response = await GET(
      makeRequest('http://localhost:3000/dev/agent-login?as=pm_admin', 'application/json'),
    );

    expect(response.status).toBe(403);
    expect(generateLinkMock).not.toHaveBeenCalled();
  });

  it('treats an absent NEXT_PUBLIC_SUPABASE_URL as NOT local', async () => {
    // A missing value must never read as safe; that is the direction that fails
    // open.
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');

    const response = await GET(
      makeRequest('http://localhost:3000/dev/agent-login?as=pm_admin', 'application/json'),
    );

    expect(response.status).toBe(403);
    expect(generateLinkMock).not.toHaveBeenCalled();
  });

  it('uses the request origin for HTML redirects in development', async () => {
    const response = await GET(
      makeRequest('http://localhost:3000/dev/agent-login?as=pm_admin', 'text/html'),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('http://localhost:3000/pm/dashboard/communities');
  });
});
