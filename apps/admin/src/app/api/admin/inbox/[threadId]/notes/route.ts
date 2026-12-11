/**
 * Platform support inbox — internal notes.
 *
 * POST /api/admin/inbox/[threadId]/notes
 *
 * A note shares `support_inbox_messages` with real emails so the thread
 * timeline is one index scan rather than a re-sorted UNION. What makes that
 * safe is not this handler but the database: `support_inbox_messages_kind_shape_check`
 * denies a `kind='note'` row any `from_email`, `to_emails` or `rfc_message_id`,
 * so a note is structurally unaddressable and cannot be emailed to anyone.
 *
 * Deliberately NOT audited via logAdminAction: the row already carries
 * `author_user_id` and `created_at`, so it is self-auditing, and a second write
 * would duplicate the record for no recall benefit.
 */
import { NextResponse, type NextRequest } from 'next/server';

import { parseAdminBody } from '@/lib/api/parse-body';
import { withAdminErrorHandler } from '@/lib/api/with-error-handler';
import { requirePlatformAdmin } from '@/lib/auth/platform-admin';
import { noteSchema, addThreadNote } from '@/lib/server/inbox-actions';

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

    const parsed = await parseAdminBody(request, noteSchema);
    if (parsed instanceof NextResponse) return parsed;

    const { status, body } = await addThreadNote(admin, threadId, parsed.body);
    return NextResponse.json(body, { status });
  },
);
