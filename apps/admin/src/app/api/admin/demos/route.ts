/**
 * Demo instances API — list and create demos.
 *
 * GET  /api/admin/demos — returns all demo instances ordered by created_at DESC
 * POST /api/admin/demos — creates a demo community with seeded data
 */
import { NextResponse, type NextRequest } from 'next/server';
import { requirePlatformAdmin } from '@/lib/auth/platform-admin';
import { sanitizeDemoRow } from '@/lib/db/demo-queries';
import { getDemoListData } from '@/lib/server/demos';
import { createDemo, createDemoSchema } from '@/lib/server/demo-lifecycle';
import { withAdminErrorHandler } from '@/lib/api/with-error-handler';

export const GET = withAdminErrorHandler(async () => {
  await requirePlatformAdmin();

  try {
    const data = await getDemoListData();
    return NextResponse.json({ data: data.map(sanitizeDemoRow) });
  } catch (error) {
    // See deletion-requests/route.ts — rethrow, same status and code, no leak.
    throw error;
  }
});

export const POST = withAdminErrorHandler(async (request: NextRequest) => {
  const admin = await requirePlatformAdmin();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'Invalid JSON body' } },
      { status: 400 },
    );
  }

  const parseResult = createDemoSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid demo payload',
          details: parseResult.error.issues,
        },
      },
      { status: 400 },
    );
  }

  const { status, body: result } = await createDemo(admin, parseResult.data);
  return NextResponse.json(result, { status });
});
