/**
 * GET  /api/admin/agent/testing-demos — internal testing demos (those with test logins).
 * POST /api/admin/agent/testing-demos — create one: `{ templateType, name }`.
 *
 * AUTHZ: requireAgentKey() — the agent API's Bearer-key gate, first line.
 * A testing demo is one whose `findDemoTestPersonaUserIds(slug)` is non-empty;
 * there is no column. Creating one is audited (`demo_created`, via agent_api).
 */
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { demoTestPersonasFor } from '@propertypro/shared';

import { withAdminErrorHandler } from '@/lib/api/with-error-handler';
import { AGENT_AUDIT_METADATA, requireAgentKey } from '@/lib/auth/agent-key';
import { findDemoTestPersonaUserIds, sanitizeDemoRow } from '@/lib/db/demo-queries';
import { createDemo } from '@/lib/server/demo-lifecycle';
import { getDemoListData } from '@/lib/server/demos';

export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  templateType: z.enum(['condo_718', 'hoa_720', 'apartment']),
  name: z.string().min(1).max(100),
});

// Same defaults as the console's new-demo page.
const DEFAULT_BRANDING = {
  primaryColor: '#C2533A', // design-tokens:exempt — brand colour a seeded demo community is created with (product data, not UI styling); mirrors the console wizard defaults
  secondaryColor: '#6B7280', // design-tokens:exempt — brand colour a seeded demo community is created with (product data, not UI styling); mirrors the console wizard defaults
  accentColor: '#F7DCD2', // design-tokens:exempt — brand colour a seeded demo community is created with (product data, not UI styling); mirrors the console wizard defaults
  fontHeading: 'Inter',
  fontBody: 'Inter',
};

function demoLink(slug: string): string | null {
  const origin = process.env.WEB_APP_ORIGIN;
  return origin ? `${origin.replace(/\/+$/, '')}/demo/${slug}` : null;
}

export const GET = withAdminErrorHandler(async (request: NextRequest) => {
  await requireAgentKey(request);

  const demos = await getDemoListData();
  const testing: Array<Record<string, unknown>> = [];
  for (const demo of demos) {
    const { data: personaIds, error } = await findDemoTestPersonaUserIds(demo.slug);
    if (error) throw new Error('Failed to look up demo test logins');
    if (personaIds.length > 0) {
      testing.push({ ...sanitizeDemoRow(demo), link: demoLink(demo.slug) });
    }
  }
  return NextResponse.json({ data: testing });
});

export const POST = withAdminErrorHandler(async (request: NextRequest) => {
  const actor = await requireAgentKey(request);

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'Invalid JSON body' } },
      { status: 400 },
    );
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid testing demo payload',
          details: parsed.error.issues,
        },
      },
      { status: 400 },
    );
  }

  const { templateType, name } = parsed.data;
  const { status, body } = await createDemo(
    actor,
    { templateType, prospectName: name, forTesting: true, branding: DEFAULT_BRANDING },
    { ...AGENT_AUDIT_METADATA },
  );
  if (status !== 201) return NextResponse.json(body, { status });

  const created = (body as { data: { demoId: number; slug: string } }).data;
  return NextResponse.json(
    {
      data: {
        demoId: created.demoId,
        slug: created.slug,
        link: demoLink(created.slug),
        roles: demoTestPersonasFor(templateType).map((persona) => persona.label),
      },
    },
    { status: 201 },
  );
});
