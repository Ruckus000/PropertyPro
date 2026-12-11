/**
 * POST /api/admin/agent/inbox/[threadId]/notes — add an internal note to a thread.
 *
 * AUTHZ: requireAgentKey() — the agent API's Bearer-key gate, first line.
 * The note text is stored as given; nothing here interprets it. Unlike a
 * console note, it is audited (`support_thread_note_added`, `via: 'agent_api'`).
 */
import { NextResponse, type NextRequest } from 'next/server';

import { parseAdminBody } from '@/lib/api/parse-body';
import { withAdminErrorHandler } from '@/lib/api/with-error-handler';
import { AGENT_AUDIT_METADATA, requireAgentKey } from '@/lib/auth/agent-key';
import { noteSchema, addThreadNote } from '@/lib/server/inbox-actions';

export const dynamic = 'force-dynamic';

interface RouteParams {
  params: Promise<{ threadId: string }>;
}

export const POST = withAdminErrorHandler(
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

    const parsed = await parseAdminBody(request, noteSchema);
    if (parsed instanceof NextResponse) return parsed;

    const { status, body } = await addThreadNote(actor, threadId, parsed.body, AGENT_AUDIT_METADATA);
    return NextResponse.json(body, { status });
  },
);
