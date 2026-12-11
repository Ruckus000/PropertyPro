/**
 * GET /api/admin/agent/health — the Health board's report.
 *
 * Passes the admin origin like the console's own health route does. Without it
 * the `Admin` row always reads "Not configured". In production
 * `resolveAdminOrigin` returns `ADMIN_APP_ORIGIN` and never the request's Host.
 *
 * AUTHZ: requireAgentKey() — the agent API's Bearer-key gate, first line.
 */
import { NextResponse, type NextRequest } from 'next/server';

import { withAdminErrorHandler } from '@/lib/api/with-error-handler';
import { requireAgentKey } from '@/lib/auth/agent-key';
import { getHealthReport } from '@/lib/server/health';
import { resolveAdminOrigin } from '@/lib/server/request-origin';

export const dynamic = 'force-dynamic';

export const GET = withAdminErrorHandler(async (request: NextRequest) => {
  await requireAgentKey(request);
  return NextResponse.json({ data: await getHealthReport({ adminOrigin: resolveAdminOrigin(request.headers) }) });
});
