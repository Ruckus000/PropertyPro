/**
 * PATCH /api/admin/agent/inbox/[threadId]/status — set a thread status.
 *
 * AUTHZ: requireAgentKey() — the agent API's Bearer-key gate, first line.
 * The message text is stored or sent as given; nothing here interprets it.
 */
import { NextResponse, type NextRequest } from 'next/server';

import { parseAdminBody } from '@/lib/api/parse-body';
import { withAdminErrorHandler } from '@/lib/api/with-error-handler';
import { AGENT_AUDIT_METADATA, requireAgentKey } from '@/lib/auth/agent-key';
import { statusSchema, setThreadStatus } from '@/lib/server/inbox-actions';

export const dynamic = 'force-dynamic';

interface RouteParams {
  params: Promise<{ threadId: string }>;
}

export const PATCH = withAdminErrorHandler(
  async (request: NextRequest, { params }: RouteParams) => {
    const actor = await requireAgentKey(request);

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

    const { status, body } = await setThreadStatus(actor, threadId, parsed.status, { ...AGENT_AUDIT_METADATA });
    return NextResponse.json(body, { status });
  },
);
