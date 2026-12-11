/**
 * Platform support inbox — triage state.
 *
 * PATCH /api/admin/inbox/[threadId]/status
 *
 * `spam` is a shelf, not a delete: the thread leaves the default list but stays
 * readable. A false positive on a statutory records request is not recoverable
 * from a deleted row, and §718 response clocks do not stop for a misfiling.
 */
import { NextResponse, type NextRequest } from 'next/server';

import { parseAdminBody } from '@/lib/api/parse-body';
import { withAdminErrorHandler } from '@/lib/api/with-error-handler';
import { requirePlatformAdmin } from '@/lib/auth/platform-admin';
import { statusSchema, setThreadStatus } from '@/lib/server/inbox-actions';

interface RouteParams {
  params: Promise<{ threadId: string }>;
}

export const PATCH = withAdminErrorHandler(
  async (request: NextRequest, { params }: RouteParams) => {
    const admin = await requirePlatformAdmin();

    const { threadId: raw } = await params;
    const threadId = Number(raw);
    if (!Number.isInteger(threadId) || threadId <= 0) {
      return NextResponse.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Invalid thread id' } },
        { status: 400 },
      );
    }

    const parsed = await parseAdminBody(request, statusSchema);
    if (parsed instanceof NextResponse) return parsed;

    const { status, body } = await setThreadStatus(admin, threadId, parsed.status);
    return NextResponse.json(body, { status });
  },
);
