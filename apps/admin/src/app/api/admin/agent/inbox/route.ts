/**
 * GET /api/admin/agent/inbox?mailbox=&status= — support inbox thread list.
 *
 * Filters behave as in the console route: unrecognised values are not rejected.
 *
 * AUTHZ: requireAgentKey() — the agent API's Bearer-key gate, first line.
 */
import { NextResponse, type NextRequest } from 'next/server';

import { withAdminErrorHandler } from '@/lib/api/with-error-handler';
import { requireAgentKey } from '@/lib/auth/agent-key';
import { getInboxThreads } from '@/lib/server/inbox';

export const dynamic = 'force-dynamic';

export const GET = withAdminErrorHandler(async (request: NextRequest) => {
  await requireAgentKey(request);

  const mailbox = request.nextUrl.searchParams.get('mailbox');
  const status = request.nextUrl.searchParams.get('status');

  return NextResponse.json({ data: await getInboxThreads({ mailbox, status }) });
});
