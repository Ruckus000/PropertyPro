/**
 * DELETE /api/admin/agent/testing-demos/:id — retire an internal testing demo.
 *
 * AUTHZ: requireAgentKey() — the agent API's Bearer-key gate, first line.
 * Refuses (409 NOT_A_TESTING_DEMO) any demo without test logins, so the key
 * cannot retire a prospect demo.
 */
import { NextResponse, type NextRequest } from 'next/server';

import { withAdminErrorHandler } from '@/lib/api/with-error-handler';
import { AGENT_AUDIT_METADATA, requireAgentKey } from '@/lib/auth/agent-key';
import { findDemoTestPersonaUserIds, getDemoById } from '@/lib/db/demo-queries';
import { retireDemo } from '@/lib/server/demo-lifecycle';

export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export const DELETE = withAdminErrorHandler(async (request: NextRequest, context: RouteContext) => {
  const actor = await requireAgentKey(request);

  const id = Number((await context.params).id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'id must be a positive integer' } },
      { status: 400 },
    );
  }

  const { data: demo } = await getDemoById(id);
  if (!demo) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: 'Demo not found' } },
      { status: 404 },
    );
  }

  const { data: personaIds, error } = await findDemoTestPersonaUserIds(demo.slug);
  if (error) throw new Error('Failed to look up demo test logins');
  if (personaIds.length === 0) {
    return NextResponse.json(
      {
        error: {
          code: 'NOT_A_TESTING_DEMO',
          message: 'Only internal testing demos can be retired through the agent API.',
        },
      },
      { status: 409 },
    );
  }

  const { status, body } = await retireDemo(actor, id, { ...AGENT_AUDIT_METADATA });
  return NextResponse.json(body, { status });
});
