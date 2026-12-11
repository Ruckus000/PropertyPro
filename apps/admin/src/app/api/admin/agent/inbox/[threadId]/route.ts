/**
 * GET /api/admin/agent/inbox/[threadId] — one thread with its messages.
 *
 * AUTHZ: requireAgentKey() — the agent API's Bearer-key gate, first line.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { NotFoundError, ValidationError } from '@propertypro/shared/http';

import { withAdminErrorHandler } from '@/lib/api/with-error-handler';
import { requireAgentKey } from '@/lib/auth/agent-key';
import { getThreadDetail } from '@/lib/server/inbox';

export const dynamic = 'force-dynamic';

interface RouteParams {
  params: Promise<{ threadId: string }>;
}

export const GET = withAdminErrorHandler(async (request: NextRequest, { params }: RouteParams) => {
  await requireAgentKey(request);

  const { threadId: raw } = await params;
  const threadId = Number(raw);
  if (!Number.isInteger(threadId) || threadId <= 0) {
    throw new ValidationError('threadId must be a positive integer');
  }

  const detail = await getThreadDetail(threadId);
  if (!detail) throw new NotFoundError('Thread not found');

  return NextResponse.json({ data: detail });
});
