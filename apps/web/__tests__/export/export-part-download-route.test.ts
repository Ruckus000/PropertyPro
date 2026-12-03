/**
 * The export volume download refuses a non-manager an archive a manager
 * requested: it holds signed E-Sign documents, which only managers can see
 * (owner decision 2026-11-30, C25). A board member may still run the export.
 */
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { accessMock, findJobMock, partsMock, presignMock, auditMock } = vi.hoisted(() => ({
  accessMock: vi.fn(),
  findJobMock: vi.fn(),
  partsMock: vi.fn(),
  presignMock: vi.fn(),
  auditMock: vi.fn(),
}));

vi.mock('@propertypro/db', () => ({
  COMMUNITY_EXPORTS_BUCKET: 'community-exports',
  COMMUNITY_EXPORT_SIGNED_URL_TTL_SECONDS: 300,
  createPresignedDownloadUrl: presignMock,
  logAuditEvent: auditMock,
}));

vi.mock('@/lib/services/export/export-route-auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/services/export/export-route-auth')>();
  return { ...actual, requireExportAccess: accessMock };
});

vi.mock('@/lib/services/export/export-job-service', () => ({
  findJobById: findJobMock,
  listJobParts: partsMock,
}));

const { GET } = await import('@/app/api/v1/export/jobs/[jobId]/parts/[partIndex]/download/route');

const READY = {
  id: 7,
  communityId: 3,
  status: 'ready',
  expiresAt: new Date(Date.now() + 86_400_000),
};

async function download(isAdmin: boolean, managersOnly: boolean | undefined) {
  accessMock.mockResolvedValue({ actorUserId: 'u-1', communityId: 3, membership: { isAdmin } });
  findJobMock.mockResolvedValue({ ...READY, manifest: managersOnly === undefined ? {} : { managersOnly } });
  return GET(
    new NextRequest('http://localhost/api/v1/export/jobs/7/parts/0/download?communityId=3'),
    { params: Promise.resolve({ jobId: '7', partIndex: '0' }) },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  partsMock.mockResolvedValue([{ partIndex: 0, storagePath: 'exports/3/t/part-000.zip', byteSize: 10 }]);
  presignMock.mockResolvedValue('https://storage.test/part-000.zip');
  auditMock.mockResolvedValue(undefined);
});

describe('export volume download', () => {
  it('refuses a board member an archive holding signed E-Sign documents, before minting a link', async () => {
    const res = await download(false, true);
    expect(res.status).toBe(403);
    expect(presignMock).not.toHaveBeenCalled();
  });

  it('gives it to a manager', async () => {
    const res = await download(true, true);
    expect(res.status).toBe(200);
    expect(presignMock).toHaveBeenCalledOnce();
  });

  it('gives a board member an archive without them', async () => {
    expect((await download(false, false)).status).toBe(200);
    expect((await download(false, undefined)).status).toBe(200);
  });
});
