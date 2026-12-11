/**
 * Demo instance API — get and delete individual demos.
 *
 * GET    /api/admin/demos/:id — returns a single demo instance
 * DELETE /api/admin/demos/:id — retires a demo: soft-deletes it and its community, bans its users
 */
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/auth/platform-admin';
import {
  getDemoById,
  updateDemo,
  sanitizeDemoRow,
} from '@/lib/db/demo-queries';
import { withAdminErrorHandler } from '@/lib/api/with-error-handler';
import { assertNoDbError } from '@/lib/api/assert-no-db-error';
import { retireDemo } from '@/lib/server/demo-lifecycle';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export const GET = withAdminErrorHandler(async (_request: Request, context: RouteContext) => {
  await requirePlatformAdmin();

  const { id: idRaw } = await context.params;
  const id = Number(idRaw);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'id must be a positive integer' } },
      { status: 400 },
    );
  }

  const { data, error } = await getDemoById(id);

  assertNoDbError(error, 'Failed to read demo instance');

  if (!data) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: 'Demo not found' } },
      { status: 404 },
    );
  }

  return NextResponse.json({ data: sanitizeDemoRow(data) });
});

export const DELETE = withAdminErrorHandler(async (_request: Request, context: RouteContext) => {
  const admin = await requirePlatformAdmin();

  const { id: idRaw } = await context.params;
  const id = Number(idRaw);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'id must be a positive integer' } },
      { status: 400 },
    );
  }

  const { status, body } = await retireDemo(admin, id);
  return NextResponse.json(body, { status });
});

export const PATCH = withAdminErrorHandler(async (request: Request, context: RouteContext) => {
  await requirePlatformAdmin();

  const { id: idRaw } = await context.params;
  const id = Number(idRaw);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'id must be a positive integer' } },
      { status: 400 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'Invalid JSON body' } },
      { status: 400 },
    );
  }

  const schema = z.object({
    prospect_name: z.string().min(1).max(255).optional(),
    external_crm_url: z.string().url().max(2048).nullable().optional(),
    prospect_notes: z.string().max(4000).nullable().optional(),
  });

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues.map((e) => e.message).join(', '),
        },
      },
      { status: 400 },
    );
  }

  // Ensure at least one field is being updated
  if (Object.keys(parsed.data).length === 0) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'No fields provided to update' } },
      { status: 400 },
    );
  }

  const { data, error } = await updateDemo(id, parsed.data);

  assertNoDbError(error, 'Failed to update demo instance');

  if (!data) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: 'Demo not found' } },
      { status: 404 },
    );
  }

  return NextResponse.json({ data: sanitizeDemoRow(data) });
});
