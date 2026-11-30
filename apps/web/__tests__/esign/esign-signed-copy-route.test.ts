/**
 * POST /api/v1/esign/sign/[submissionExternalId]/[slug]/download: the wire
 * shape, what the route hands the service, and that a refusal is a 422 with the
 * service's sentence. Who may download is esign-signed-copy.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { UnprocessableEntityError } from '../../src/lib/api/errors';

const h = vi.hoisted(() => ({ createSignedCopyLink: vi.fn() }));

vi.mock('@/lib/services/esign-service', () => ({ createSignedCopyLink: h.createSignedCopyLink }));

import { POST } from '../../src/app/api/v1/esign/sign/[submissionExternalId]/[slug]/download/route';

const params = (over: Record<string, string> = {}) => ({
  params: Promise.resolve({ submissionExternalId: 'ext-10', slug: 'slug-4', ...over }),
});
const post = (headers: Record<string, string> = {}, route = params()) =>
  POST(
    new NextRequest('http://localhost:3000/api/v1/esign/sign/ext-10/slug-4/download', {
      method: 'POST',
      headers,
    }),
    route,
  );

beforeEach(() => vi.clearAllMocks());

describe('POST /api/v1/esign/sign/[ext]/[slug]/download', () => {
  it('answers { data: { downloadUrl } } and passes the link pair, the address and the agent', async () => {
    h.createSignedCopyLink.mockResolvedValue({ downloadUrl: 'https://storage.example.test/x' });
    const response = await post({ 'user-agent': 'UA/1', 'x-forwarded-for': '203.0.113.9' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { downloadUrl: 'https://storage.example.test/x' } });
    expect(h.createSignedCopyLink).toHaveBeenCalledWith('slug-4', 'ext-10', {
      ipAddress: expect.any(String),
      userAgent: 'UA/1',
    });
  });

  it("is a 422 with the service's sentence when the copy is not available", async () => {
    h.createSignedCopyLink.mockRejectedValue(new UnprocessableEntityError('The signed copy is not ready yet.'));
    const response = await post();
    expect(response.status).toBe(422);
    expect((await response.json()).error.message).toBe('The signed copy is not ready yet.');
  });

  it('rejects an empty slug before reaching the service', async () => {
    const response = await post({}, params({ slug: '' }));
    expect(response.status).toBe(400);
    expect(h.createSignedCopyLink).not.toHaveBeenCalled();
  });
});
