/**
 * Send a reply from the platform support inbox.
 *
 * POST /api/admin/inbox/[threadId]/reply
 *
 * ── This is the only path in the product that emails an arbitrary external
 *    address from a PropertyPro sender. Two rules follow. ──
 *
 * 1. THE RECIPIENT IS SERVER-DERIVED. The body schema accepts `{ body }` and
 *    nothing else; `to` comes from the thread row after it is loaded. Accepting
 *    a client-supplied recipient would turn an authenticated-admin XSS or CSRF
 *    into an open relay sending from support@getpropertypro.com — with our SPF,
 *    our DKIM and our domain reputation behind it.
 *
 * 2. NO AUTOMATIC SEND, EVER. This handler is reached only through
 *    `requirePlatformAdmin()`; the inbound webhook must never call it. No
 *    auto-acknowledgement, no vacation responder, no bounce-on-spam. Replying
 *    automatically to mail arriving at a published address is how a domain ends
 *    up on a blocklist.
 */
import { NextResponse, type NextRequest } from 'next/server';

import { parseAdminBody } from '@/lib/api/parse-body';
import { withAdminErrorHandler } from '@/lib/api/with-error-handler';
import { requirePlatformAdmin } from '@/lib/auth/platform-admin';
import { replySchema, sendInboxReply } from '@/lib/server/inbox-actions';

interface RouteParams {
  params: Promise<{ threadId: string }>;
}

export const POST = withAdminErrorHandler(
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

    const parsed = await parseAdminBody(request, replySchema);
    if (parsed instanceof NextResponse) return parsed;

    const { status, body } = await sendInboxReply(admin, threadId, parsed.body);
    return NextResponse.json(body, { status });
  },
);
