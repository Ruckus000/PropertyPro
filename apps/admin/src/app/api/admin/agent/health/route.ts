/**
 * GET /api/admin/agent/health — the Health board's report.
 *
 * AUTHZ: requireAgentKey() — the agent API's Bearer-key gate, first line.
 */
import { NextResponse, type NextRequest } from 'next/server';

import { withAdminErrorHandler } from '@/lib/api/with-error-handler';
import { requireAgentKey } from '@/lib/auth/agent-key';
import { getHealthReport } from '@/lib/server/health';

export const dynamic = 'force-dynamic';

export const GET = withAdminErrorHandler(async (request: NextRequest) => {
  await requireAgentKey(request);
  return NextResponse.json({ data: await getHealthReport() });
});
