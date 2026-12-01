// Steps both communities share.
import { addDoc, at, dateOnly, ins, longDate, minutesAgo, monthDay, monthYear, secondDow, sql, today } from './lib.mjs';

export async function setupCommunity(c, patch) {
  const [row] = await sql`select id from communities where slug = ${c.slug} and deleted_at is null`;
  if (!row) throw new Error(`Community ${c.slug} is missing; run pnpm agent:fixture:community first.`);
  c.id = Number(row.id);
  // The audit log is append-only, so a second run would leave its old entries pointing at replaced records.
  const [{ n }] = await sql`select count(*)::int n from units where community_id = ${c.id}`;
  if (n > 0) throw new Error(`${c.slug} is already populated; run scripts/agent-showcase/setup.sh --reset.`);
  await sql`update communities set ${sql({
    ...patch, address_line1: c.address1, city: c.city, state: 'FL', zip_code: c.zip,
    subscription_status: 'active', subscription_current_period_end_at: at(22),
    transparency_enabled: true, transparency_acknowledged_at: at(-200), snowbird_digest_enabled: true,
    site_onboarding_completed_at: at(-320), site_live_notice_dismissed_at: at(-320), created_at: at(-340),
  })} where id = ${c.id}`;
  c.cat = Object.fromEntries((await sql`select id, name from document_categories where community_id = ${c.id} and deleted_at is null`).map((r) => [r.name, Number(r.id)]));
}

/**
 * A year of dues ending with one period that is still to come, whatever day this runs: the due
 * day is `lead` days ahead, held to this month's 28th, or early next month in its last days.
 * `behind[unitId]` = how many past periods that unit owes, as well as the coming one.
 */
export function dueDates(months, lead) {
  const rollsOver = today + 3 > 28;
  const dueDay = rollsOver ? 5 : Math.min(28, today + lead);
  const lastMonth = rollsOver ? 1 : 0;
  const periods = [];
  for (let m = lastMonth; m > lastMonth - 12; m -= months) {
    periods.unshift({ due: monthDay(m, dueDay), billed: Math.min(monthDay(m, 1), 0) });
  }
  return { dueDay, periods };
}
export async function dues(c, { title, description, cents, months, lead, behind = {}, special }) {
  const { dueDay, periods } = dueDates(months, lead);
  const [aid] = await ins('assessments', {
    community_id: c.id, title, description, amount_cents: cents, frequency: months === 1 ? 'monthly' : 'quarterly', due_day: dueDay,
    late_fee_amount_cents: 2500, late_fee_days_grace: 10, start_date: dateOnly(periods[0].billed), is_active: true, created_by_user_id: c.manager, created_at: at(periods[0].billed - 10),
  });
  const items = [];
  c.units.forEach((u, ui) => {
    periods.forEach(({ due, billed }, pi) => {
      const i = items.length;
      const owes = behind[u.id] ?? 0;
      const coming = pi === periods.length - 1;
      // Roughly three in five have already paid the period that is coming due.
      const paid = coming ? owes === 0 && ui % 5 < 3 && u.id !== c.heroUnit : periods.length - 2 - pi >= owes;
      // Paid up to five days early, never before the charge and never in the future.
      const paidDay = Math.max(billed, Math.min(due - (i % 6), 0));
      const paidAt = paidDay === 0 ? minutesAgo(1 + (i % 50)) : at(paidDay, `${10 + (i % 8)}:15`);
      items.push({ u, due, billed, paid, paidDay, paidAt, late: !paid && !coming });
    });
  });
  const ids = await ins('assessment_line_items', items.map((x) => ({
    assessment_id: aid, community_id: c.id, unit_id: x.u.id, amount_cents: cents, due_date: dateOnly(x.due),
    status: x.paid ? 'paid' : x.late ? 'overdue' : 'pending', paid_at: x.paid ? x.paidAt : null,
    late_fee_cents: x.late ? 2500 : 0, created_at: at(x.billed, '00:05'),
  })));
  const ledger = [];
  items.forEach((x, i) => {
    const base = { community_id: c.id, source_type: 'assessment', source_id: String(ids[i]), unit_id: x.u.id, created_by_user_id: c.manager, metadata: { assessmentId: aid, lineItemId: ids[i] } };
    ledger.push({ ...base, entry_type: 'assessment', amount_cents: cents, description: `${title} (${monthYear(x.due)})`, effective_date: dateOnly(x.billed), created_at: at(x.billed, '00:05') });
    if (x.paid) ledger.push({ ...base, entry_type: 'payment', source_type: 'payment', amount_cents: -cents, description: i % 4 ? 'Payment received: bank transfer' : 'Payment received: check', effective_date: dateOnly(x.paidDay), created_at: x.paidAt });
    // The day after the grace period ends. The latest past due date is always more than 11 days back.
    if (x.late) ledger.push({ ...base, entry_type: 'fee', amount_cents: 2500, description: 'Late fee', effective_date: dateOnly(x.due + 11), created_at: at(x.due + 11, '01:00') });
  });
  let specialId;
  if (special) {
    const [sid] = await ins('assessments', { community_id: c.id, title: special.title, description: special.description, amount_cents: special.cents, frequency: 'one_time', due_day: 15, late_fee_amount_cents: 0, late_fee_days_grace: 15, start_date: dateOnly(special.due), is_active: true, created_by_user_id: c.manager, created_at: at(special.due - 45) });
    specialId = sid;
    const sIds = await ins('assessment_line_items', c.units.map((u, i) => ({ assessment_id: sid, community_id: c.id, unit_id: u.id, amount_cents: special.cents, due_date: dateOnly(special.due), status: i % 36 === 5 ? 'overdue' : 'paid', paid_at: i % 36 === 5 ? null : at(Math.min(special.due - (i % 9), -1)), late_fee_cents: 0, created_at: at(special.due - 40) })));
    c.units.forEach((u, i) => {
      const base = { community_id: c.id, source_type: 'assessment', source_id: String(sIds[i]), unit_id: u.id, created_by_user_id: c.manager, metadata: { assessmentId: sid, lineItemId: sIds[i] } };
      ledger.push({ ...base, entry_type: 'assessment', amount_cents: special.cents, description: special.title, effective_date: dateOnly(special.due - 40), created_at: at(special.due - 40) });
      if (i % 36 !== 5) ledger.push({ ...base, source_type: 'payment', entry_type: 'payment', amount_cents: -special.cents, description: 'Payment received: bank transfer', effective_date: dateOnly(Math.min(special.due - (i % 9), -1)), created_at: at(Math.min(special.due - (i % 9), -1)) });
    });
  }
  await ins('ledger_entries', ledger);
  return { specialId };
}

/** Monthly board meetings for the past year, each with a notice and approved minutes. */
export async function pastBoardMeetings(c, { weekday, hm, location, topics }) {
  const audit = [];
  // The second such weekday of each month, so every title names a different month.
  const days = [];
  for (let m = -12; m <= 0; m += 1) days.push(secondDow(m, weekday));
  const past = days.filter((d) => d < 0).slice(-11);
  let latestMinutes;
  for (const [n, day] of past.entries()) {
    const m = past.length - n;
    const title = `Board Meeting: ${monthYear(day)}`;
    const t = topics[m % topics.length];
    const minutes = m === 1 ? null : await addDoc(c, {
      title: `Board Minutes, ${longDate(day)}`, category: 'Meeting Records', posted: day + 32 > -1 ? -1 : day + 32, subtitle: `Approved by the Board of Directors`,
      sections: [['Call to order', `The meeting was called to order at ${hm === '18:30' ? '6:30' : '6:00'} p.m. A quorum of directors was present.`], ['Treasurer\'s report', 'The Treasurer presented the monthly income and expense statement. Operating expenses were within the adopted budget.'], ['Manager\'s report', t], ['New business', 'The Board reviewed vendor proposals and set the date of the next regular meeting.'], ['Adjournment', 'There being no further business, the meeting was adjourned.']],
    });
    const [id] = await ins('meetings', { community_id: c.id, title, meeting_type: 'board', starts_at: at(day, hm), ends_at: at(day, '20:00'), location, agenda: ['Call to order', 'Approval of prior minutes', 'Treasurer\'s report', t, 'Open forum'].join('\n'), notice_posted_at: at(day - 4, '09:30'), minutes_approved_at: minutes ? at(Math.min(day + 30, -1), '19:00') : null, minutes_document_id: minutes, created_at: at(day - 20) });
    if (minutes) latestMinutes = { id: minutes, posted: Math.min(day + 32, -1) };
    if (minutes) await ins('meeting_documents', { community_id: c.id, meeting_id: id, document_id: minutes, attached_by: c.manager });
    audit.push({ action: 'meeting_notice_posted', resource_type: 'meeting', resource_id: String(id), created_at: at(day - 4, '09:30') });
  }
  return { audit, latestMinutes };
}

/** Monthly statements for the past year, each posted on the 8th of the month after. */
export async function statements(c) {
  let latest;
  for (let m = -11; m <= -1; m += 1) {
    const posted = monthDay(m + 1, 8);
    if (posted >= 0) break;
    latest = { id: await addDoc(c, { title: `Income and Expense Statement, ${monthYear(monthDay(m, 15))}`, category: 'Financial Records', posted }), posted };
  }
  return latest;
}

/** Post each checklist record on time, leave `pending` ones counting down, mark `na` ones not applicable. */
export async function compliance(c, { docs, pending = {}, na = {} }) {
  for (const [key, days] of Object.entries(pending)) {
    await sql`update compliance_checklist_items set document_id = null, document_posted_at = null, deadline = ${at(days, '17:00')}, created_at = ${at(days - 30, '17:00')} where community_id = ${c.id} and template_key = ${key}`;
  }
  for (const [key, reason] of Object.entries(na)) {
    await sql`update compliance_checklist_items set is_applicable = false, not_applicable_reason = ${reason}, deadline = case when deadline is null then null else ${at(-310)}::timestamptz end, created_at = ${at(-340)} where community_id = ${c.id} and template_key = ${key}`;
  }
  for (const [key, { id, posted }] of Object.entries(docs)) {
    await sql`update compliance_checklist_items set document_id = ${id}, document_posted_at = ${at(posted, '10:20')}, deadline = case when deadline is null then null else ${at(-310)}::timestamptz end, created_at = ${at(-340)}, is_applicable = true where community_id = ${c.id} and template_key = ${key}`;
  }
}

/** Replaces the starter site's sections with these, and adds one entry to its publish log. */
export async function website(c, sections) {
  const [home] = await sql`select page_id from site_blocks where community_id = ${c.id} and block_type = 'hero' and is_draft = false`;
  await sql`delete from site_blocks where community_id = ${c.id}`;
  await ins('site_blocks', sections.map(([block_type, content], n) => ({ community_id: c.id, block_order: n + 1, block_type, content, is_draft: false, published_at: at(-12), page_id: home.page_id })));
  await sql`update communities set site_published_at = ${at(-12, '11:30')} where id = ${c.id}`;
  await ins('site_publish_snapshots', { community_id: c.id, published_at: at(-12, '11:30'), actor_user_id: c.manager, change_count: 3, change_labels: ['Amenities', 'Board', 'Questions'] });
}

export async function setOnboardingDone(c) {
  await sql`update onboarding_checklist_items set completed_at = ${at(-300)} where community_id = ${c.id}`;
}
export async function audit(c, rows) {
  await ins('compliance_audit_log', rows.map((r) => ({ community_id: c.id, user_id: r.user_id ?? c.manager, action: r.action, resource_type: r.resource_type, resource_id: r.resource_id, old_values: r.old_values ?? null, new_values: r.new_values ?? null, created_at: r.created_at })));
}
