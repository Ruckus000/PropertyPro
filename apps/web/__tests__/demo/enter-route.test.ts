/**
 * Unit tests for POST /api/v1/demo/[slug]/enter: a prospect's first entry fills
 * the demo's website with its suggested look, before the visitor is signed in.
 * What the fill does is site-look-service.test.ts and
 * new-community-look.integration.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const {
  getDemoInstanceForEntryMock,
  createDemoSessionMock,
  emitConversionEventMock,
  fillDemoCommunitySiteMock,
  findDemoTestPersonaUsersMock,
} = vi.hoisted(() => ({
  findDemoTestPersonaUsersMock: vi.fn(),
  getDemoInstanceForEntryMock: vi.fn(),
  createDemoSessionMock: vi.fn(),
  emitConversionEventMock: vi.fn(),
  fillDemoCommunitySiteMock: vi.fn(),
}));

vi.mock('@/lib/services/demo-conversion', () => ({
  getDemoInstanceForEntry: getDemoInstanceForEntryMock,
  findDemoTestPersonaUsers: findDemoTestPersonaUsersMock,
}));
vi.mock('@/lib/services/demo-session', () => ({
  createDemoSession: createDemoSessionMock,
}));
vi.mock('@/lib/services/conversion-events', () => ({
  emitConversionEvent: emitConversionEventMock,
}));
vi.mock('@/lib/services/site-look-service', () => ({
  fillDemoCommunitySite: fillDemoCommunitySiteMock,
}));

import { POST } from '../../src/app/api/v1/demo/[slug]/enter/route';

const INSTANCE = {
  id: 5,
  seededCommunityId: 42,
  demoResidentEmail: 'demo-resident@demo-harbor.example',
  demoBoardEmail: 'demo-board@demo-harbor.example',
  demoResidentUserId: 'resident-1',
  demoBoardUserId: 'board-1',
  isDemo: true,
  demoExpiresAt: new Date('2099-06-01'),
};

function enter(role: string = 'board') {
  const request = new NextRequest('http://localhost:3000/api/v1/demo/demo-harbor/enter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
  });
  return POST(request, { params: Promise.resolve({ slug: 'demo-harbor' }) });
}

describe('POST /api/v1/demo/[slug]/enter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getDemoInstanceForEntryMock.mockResolvedValue(INSTANCE);
    createDemoSessionMock.mockResolvedValue({ ok: true, cookies: [] });
    emitConversionEventMock.mockResolvedValue(undefined);
    fillDemoCommunitySiteMock.mockResolvedValue(undefined);
    findDemoTestPersonaUsersMock.mockResolvedValue([]);
  });

  it("fills the demo's website with its suggested look before it signs the visitor in", async () => {
    const response = await enter('board');

    expect(response.status).toBe(303);
    expect(fillDemoCommunitySiteMock).toHaveBeenCalledTimes(1);
    expect(fillDemoCommunitySiteMock).toHaveBeenCalledWith(42);
    // The site is there before the visitor lands on it.
    expect(fillDemoCommunitySiteMock.mock.invocationCallOrder[0]).toBeLessThan(
      createDemoSessionMock.mock.invocationCallOrder[0] ?? Infinity,
    );
  });

  it('does not touch the site of a demo that has expired', async () => {
    getDemoInstanceForEntryMock.mockResolvedValue({ ...INSTANCE, demoExpiresAt: new Date('2000-01-01') });

    const response = await enter();

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toContain('/demo/demo-harbor');
    expect(fillDemoCommunitySiteMock).not.toHaveBeenCalled();
    expect(createDemoSessionMock).not.toHaveBeenCalled();
  });

  it('does not touch the site of a community that is not a demo', async () => {
    getDemoInstanceForEntryMock.mockResolvedValue({ ...INSTANCE, isDemo: false });

    const response = await enter();

    expect(response.status).toBe(404);
    expect(fillDemoCommunitySiteMock).not.toHaveBeenCalled();
  });

  it('does not touch a site when the demo was never set up', async () => {
    getDemoInstanceForEntryMock.mockResolvedValue({ ...INSTANCE, seededCommunityId: null });

    const response = await enter();

    expect(response.status).toBe(404);
    expect(fillDemoCommunitySiteMock).not.toHaveBeenCalled();
  });

  describe('internal testing roles', () => {
    const ROOT_EMAIL = 'demo-root-manager@demo-harbor.getpropertypro.com';

    it("signs in as the testing demo's login for that role and lands on the dashboard", async () => {
      findDemoTestPersonaUsersMock.mockResolvedValue([{ userId: 'root-1', email: ROOT_EMAIL }]);

      const response = await enter('root-manager');

      expect(response.status).toBe(303);
      expect(findDemoTestPersonaUsersMock).toHaveBeenCalledWith('demo-harbor');
      expect(createDemoSessionMock).toHaveBeenCalledWith(ROOT_EMAIL);
      expect(response.headers.get('location')).toContain('/dashboard?communityId=42');
      // Testing sign-ins are not prospect activity.
      expect(emitConversionEventMock).not.toHaveBeenCalled();
    });

    it('refuses a role whose login this demo does not have, as a prospect demo has none', async () => {
      const response = await enter('root-manager');

      expect(response.status).toBe(404);
      expect(createDemoSessionMock).not.toHaveBeenCalled();
    });

    it('refuses a role that is not a demo or testing role', async () => {
      const response = await enter('super_admin');

      expect(response.status).toBe(400);
      expect(findDemoTestPersonaUsersMock).not.toHaveBeenCalled();
      expect(createDemoSessionMock).not.toHaveBeenCalled();
    });

    it('still signs a prospect in as the board login and records the entry', async () => {
      const response = await enter('board');

      expect(createDemoSessionMock).toHaveBeenCalledWith(INSTANCE.demoBoardEmail);
      expect(findDemoTestPersonaUsersMock).not.toHaveBeenCalled();
      expect(emitConversionEventMock).toHaveBeenCalledTimes(1);
      expect(response.headers.get('location')).toContain('/dashboard?communityId=42');
    });
  });

  describe('redirect host', () => {
    // The page is served from www while NEXT_PUBLIC_APP_URL names the bare
    // domain. The CSP's `form-action 'self'` blocks a redirect to another host,
    // so the Location must stay on the host the form was posted to.
    const PAGE_ORIGIN = 'https://www.getpropertypro.com';

    function enterOnWww(role: string) {
      const request = new NextRequest(`${PAGE_ORIGIN}/api/v1/demo/demo-harbor/enter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ role }).toString(),
      });
      return POST(request, { params: Promise.resolve({ slug: 'demo-harbor' }) });
    }

    beforeEach(() => {
      vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://getpropertypro.com');
    });

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('sends the board login to the dashboard on the same host', async () => {
      const response = await enterOnWww('board');

      expect(response.status).toBe(303);
      const location = new URL(response.headers.get('location') ?? '');
      expect(location.origin).toBe(PAGE_ORIGIN);
      expect(`${location.pathname}${location.search}`).toBe('/dashboard?communityId=42');
    });

    it('sends the resident login to the mobile app on the same host', async () => {
      const response = await enterOnWww('resident');

      expect(response.status).toBe(303);
      const location = new URL(response.headers.get('location') ?? '');
      expect(location.origin).toBe(PAGE_ORIGIN);
      expect(`${location.pathname}${location.search}`).toBe('/mobile?communityId=42');
    });

    it('sends a testing role to the dashboard on the same host', async () => {
      findDemoTestPersonaUsersMock.mockResolvedValue([
        { userId: 'root-1', email: 'demo-root-manager@demo-harbor.getpropertypro.com' },
      ]);

      const response = await enterOnWww('root-manager');

      expect(response.status).toBe(303);
      const location = new URL(response.headers.get('location') ?? '');
      expect(location.origin).toBe(PAGE_ORIGIN);
      expect(`${location.pathname}${location.search}`).toBe('/dashboard?communityId=42');
    });
  });
});
