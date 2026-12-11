import { NextResponse, type NextRequest } from 'next/server';
import { withErrorHandler } from '@/lib/api/error-handler';
import { requireCronSecret } from '@/lib/api/cron-auth';
import { bulkEmitConversionEvents, emitConversionEvent } from '@/lib/services/conversion-events';
import {
  banDemoAuthUser,
  findDemoTestPersonaUsers,
  findDemosEnteringGrace,
  findExpiredDemos,
  softDeleteExpiredDemo,
} from '@/lib/services/demo-conversion';
import { withCronJob } from '@/lib/cron/with-cron-job';
import { formatErrorForLog } from '@propertypro/shared/observability';

const handler = withErrorHandler(async (req: NextRequest) => {
  requireCronSecret(req, process.env.DEMO_EXPIRY_CRON_SECRET, process.env.CRON_SECRET);

  const now = new Date();

  // ── Step 1: Detect demos entering grace period ──
  const enteringGrace = await findDemosEnteringGrace(now);

  const graceEvents = enteringGrace.map((row) => ({
    demoId: row.demoInstanceId,
    communityId: row.communityId,
    eventType: 'grace_started' as const,
    source: 'cron' as const,
    dedupeKey: `demo:${row.demoInstanceId}:grace_started`,
    occurredAt: row.trialEndsAt ?? now,
  }));

  if (graceEvents.length > 0) {
    await bulkEmitConversionEvents(graceEvents);
  }

  if (enteringGrace.length > 0) {
    console.info(`[expire-demos] emitted grace_started for ${enteringGrace.length} demo(s)`);
  }

  // ── Step 2: Expire demos past demo_expires_at ──
  const expired = await findExpiredDemos(now);
  let count = 0;
  // Reported as `failed` (a withCronJob FAILURE_KEY), so a ban that did not
  // land surfaces on the cron monitor instead of only in a log line.
  let banFailures = 0;

  for (const row of expired) {
    // Look up the demo's internal-testing logins BEFORE retiring it: once it is
    // soft-deleted this query no longer finds the demo, so a lookup that failed
    // after the delete would leave those logins live with no retry. Failing
    // here skips the demo; the next run finds it again.
    let testPersonas: Array<{ userId: string }>;
    try {
      testPersonas = await findDemoTestPersonaUsers(row.slug);
    } catch (err) {
      banFailures++;
      console.warn(
        `[expire-demos] skipped community ${row.communityId}: test-login lookup failed: ${formatErrorForLog(err)}`,
      );
      continue;
    }

    const deleted = await softDeleteExpiredDemo({
      communityId: row.communityId,
      demoInstanceId: row.demoInstanceId,
      now,
    });
    // Converted since it was found: a paying customer now. No ban, no
    // demo_soft_deleted event (one-time by dedupe key), not counted.
    if (!deleted) {
      console.info(`[expire-demos] skipped community ${row.communityId}: converted after it was found`);
      continue;
    }

    // Ban demo auth users: board, resident, and any internal-testing logins
    const userIds = [
      row.demoResidentUserId,
      row.demoBoardUserId,
      ...testPersonas.map((persona) => persona.userId),
    ].filter(Boolean);
    for (const userId of userIds) {
      const result = await banDemoAuthUser(userId!);
      if (result.ok) {
        console.info(`[expire-demos] banned demo user ${userId}`);
      } else {
        // Non-fatal for the rest of the run, but counted: this login is live.
        banFailures++;
        console.warn(`[expire-demos] failed to ban demo user ${userId}: ${result.error}`);
      }
    }

    // Emit demo_soft_deleted event (awaited best-effort)
    await emitConversionEvent({
      demoId: row.demoInstanceId,
      communityId: row.communityId,
      eventType: 'demo_soft_deleted',
      source: 'cron',
      dedupeKey: `demo:${row.demoInstanceId}:soft_deleted`,
      occurredAt: now,
    });

    console.info(
      `[expire-demos] expired community ${row.communityId} / demo instance ${row.demoInstanceId}`,
    );
    count++;
  }

  return NextResponse.json({
    data: {
      expired: count,
      graceDetected: enteringGrace.length,
      failed: banFailures,
    },
  });
});

// Vercel Cron issues GET; the GitHub-Actions era of this job issued POST.
// One handler serves both so the scheduler's verb can never be the thing that
// breaks the job. Neither verb reads a body or query params, so they are
// genuinely interchangeable.
const cronHandler = withCronJob('expire-demos', handler);

export const GET = cronHandler;
export const POST = cronHandler;
