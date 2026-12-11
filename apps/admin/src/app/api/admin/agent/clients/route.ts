/**
 * GET /api/admin/agent/clients[?id=|?slug=] — the client portfolio, or one row of it.
 *
 * AUTHZ: requireAgentKey() — the agent API's Bearer-key gate, first line.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { NotFoundError, ValidationError } from '@propertypro/shared/http';

import { withAdminErrorHandler } from '@/lib/api/with-error-handler';
import { requireAgentKey } from '@/lib/auth/agent-key';
import { getClientsData } from '@/lib/server/clients';

export const dynamic = 'force-dynamic';

export const GET = withAdminErrorHandler(async (request: NextRequest) => {
  await requireAgentKey(request);

  const params = request.nextUrl.searchParams;
  const rawId = params.get('id');
  const slug = params.get('slug');

  const data = await getClientsData();
  if (!rawId && !slug) return NextResponse.json({ data });

  let id: number | null = null;
  if (rawId) {
    id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('id must be a positive integer');
  }

  const clients = data.clients.filter((c) => (id !== null ? c.id === id : c.slug === slug));
  if (clients.length === 0) throw new NotFoundError('Client not found');

  return NextResponse.json({ data: { ...data, clients } });
});
