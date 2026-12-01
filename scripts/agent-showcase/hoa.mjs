// Larkmoor Preserve: a fictional 118-home §720 association near Lakeland.
import { rgb } from 'pdf-lib';
import { randomUUID } from 'node:crypto';
import { addDoc, addResident, at, dateOnly, dow, ins, longDate, makePdf, persona, residentsByUnit, secondDow, sql, upload, YEAR } from './lib.mjs';
import { audit as writeAudit, compliance, dues, dueDates, pastBoardMeetings, setOnboardingDone, setupCommunity, statements, website } from './common.mjs';

export async function seedHoa() {
  const c = { slug: 'agent-larkmoor-preserve', key: 'lp', legalName: 'Larkmoor Preserve Homeowners Association, Inc.', address1: '400 Larkmoor Boulevard', city: 'Lakeland', zip: '33813', areaCode: '863', pdfColor: rgb(0.176, 0.369, 0.29) };
  await setupCommunity(c, {
    name: 'Larkmoor Preserve', short_name: 'Larkmoor', unit_count: 118, office_hours: 'Tuesday and Thursday, 10:00 a.m. to 3:00 p.m.',
    contact_name: 'Renee Castellano', contact_email: 'office@larkmoorpreserve.example', contact_phone: '(863) 555-0128', subscription_plan: 'professional',
  });
  c.manager = await persona(c, 'renee.castellano', { title: 'Community Manager', name: 'Renee Castellano', phone: '+18635550128' });
  const president = await persona(c, 'thomas.okafor', { title: 'Board President', name: 'Thomas Okafor', phone: '+18635550133' });
  const helen = await persona(c, 'helen.brandt', { title: 'ARC Chair', name: 'Helen Brandt', phone: '+18635550144' });
  const grace = await persona(c, 'grace.lindqvist', { title: 'Owner', name: 'Grace Lindqvist', phone: '+18635550156' });
  const andre = await persona(c, 'andre.whitlock', { title: 'Tenant', name: 'Andre Whitlock', phone: '+18635550167' });

  const streets = [['Heron Loop', 102, 26], ['Sandhill Court', 201, 18], ['Larkmoor Boulevard', 410, 30], ['Cypress Bend', 611, 24], ['Egret Way', 805, 20]];
  const unitRows = [];
  for (const [street, start, n] of streets) for (let k = 0; k < n; k += 1) unitRows.push({ community_id: c.id, unit_number: `${start + k * 4}`, building: street, bedrooms: 3 + (k % 3 === 0 ? 1 : 0), bathrooms: 2 + (k % 4 === 0 ? 1 : 0), sqft: 1850 + (k * 137) % 980, occupancy: 'owner_occupied', occupancy_confirmed_at: at(-60) });
  const uids = await ins('units', unitRows);
  c.units = uids.map((id, k) => ({ id, number: `${unitRows[k].unit_number} ${unitRows[k].building}` }));
  const unit = (n) => { const u = c.units.find((x) => x.number === n); if (!u) throw new Error(`no unit ${n}`); return u.id; };
  const assign = async (userId, number, owner) => {
    await sql`update user_roles set unit_id = ${unit(number)} where user_id = ${userId} and community_id = ${c.id}`;
    if (owner) await sql`update units set owner_user_id = ${userId} where id = ${unit(number)}`;
  };
  await assign(grace, '118 Heron Loop', true); await assign(president, '434 Larkmoor Boulevard', true); await assign(helen, '213 Sandhill Court', true); await assign(andre, '623 Cypress Bend', false);
  c.heroUnit = unit('118 Heron Loop');
  const reserved = new Set(['118 Heron Loop', '434 Larkmoor Boulevard', '213 Sandhill Court', '623 Cypress Bend']);
  const people = [];
  let i = 300;
  for (const u of c.units) {
    if (reserved.has(u.number)) continue;
    i += 1;
    if (i % 29 === 0) await sql`update units set occupancy = 'vacant' where id = ${u.id}`;
    const o = await addResident(c, i, { owner: true });
    await assign(o.id, u.number, true);
    people.push({ ...o, unit: u });
  }
  const investor = await addResident(c, 299, { owner: true });
  await assign(investor.id, '623 Cypress Bend', true);
  await sql`update units set occupancy = 'rented' where id = ${unit('623 Cypress Bend')}`;
  const of = residentsByUnit(people);
  for (const [p, t] of [[of('146 Heron Loop'), 'Vice President'], [of('438 Larkmoor Boulevard'), 'Treasurer'], [of('667 Cypress Bend'), 'Secretary']]) await sql`update user_roles set designation = 'board_member', display_title = ${t} where user_id = ${p.id} and community_id = ${c.id}`;

  // ── records ──
  const D = (title, category, posted, extra = {}) => addDoc(c, { title, category, posted, ...extra });
  const ccr = await D('Declaration of Covenants, Conditions and Restrictions', 'Governing Documents', -318, { publicAccess: true, sections: [['Property subject to declaration', 'The real property described in Exhibit A is held, transferred and occupied subject to these covenants.'], ['Architectural control', 'No structure, fence, wall or exterior change may be started until plans are approved in writing by the Architectural Review Committee.'], ['Maintenance of lots', 'Each owner keeps the lot, including turf and plantings, in a neat and healthy condition.'], ['Parking', 'Recreational vehicles and trailers may not be parked on a street or driveway for more than 48 hours.'], ['Assessments', 'Each lot is subject to quarterly assessments for the common expenses of the Association.']] });
  const articles = await D('Articles of Incorporation', 'Governing Documents', -318);
  const bylaws = await D('Bylaws and Community Rules', 'Governing Documents', -318, { publicAccess: true });
  const retention = await D('Records Retention Rules', 'Governing Documents', -290);
  await D('Architectural Guidelines', 'Governing Documents', -205, { sections: [['Exterior colors', 'Exterior paint is selected from the approved palette. Trim may be one shade lighter or darker.'], ['Fences', 'Fences are black aluminum or white vinyl and may not exceed six feet in rear yards.'], ['Roofs', 'Tile and dimensional shingle are approved. Colors follow the approved palette.'], ['Solar', 'Solar collectors are permitted as provided by section 163.04, Florida Statutes.'], ['Denials', 'A denial states in writing the rule or covenant relied on and the specific part of the request that does not conform.']] });
  const budget = await D(`Adopted Annual Budget ${dateOnly(-316).slice(0, 4)}`, 'Financial Records', -316, { publicAccess: true });
  await D(`Proposed Annual Budget ${YEAR + 1}`, 'Financial Records', -5, { publicAccess: true });
  const report = await D(`Annual Financial Report ${Number(dateOnly(-230).slice(0, 4)) - 1}`, 'Financial Records', -230);
  const stmt = await statements(c);
  const notice = await D('Notice of Annual Members\' Meeting', 'Meeting Records', -3, { publicAccess: true });
  await D('Annual Members\' Meeting Minutes', 'Meeting Records', -290);
  const policy = await D('Master Property and Liability Policy', 'Insurance', -160);
  const bids = await D('Pond Bank Restoration Bids', 'Contracts', -34);
  const landscape = await D('Landscape Services Agreement', 'Contracts', -260);
  await D('Clubhouse Rental Agreement', 'Correspondence', -80);
  await D('New Homeowner Guide', 'Correspondence', -52);
  await D('Stormwater Pond Inspection', 'Inspection Reports', -110);
  await compliance(c, {
    docs: { '720_governing_docs': { id: ccr, posted: -318 }, '720_articles': { id: articles, posted: -318 }, '720_bylaws_rules': { id: bylaws, posted: -318 }, '720_retention_rules': { id: retention, posted: -290 }, '720_budget': { id: budget, posted: -316 }, '720_financial_report': { id: report, posted: -230 }, '720_monthly_statements': stmt, '720_meeting_notices': { id: notice, posted: -3 }, '720_insurance': { id: policy, posted: -160 }, '720_bids': { id: bids, posted: -34 } },
    pending: { '720_contracts': 3, '720_director_certifications': 24 },
    na: { '720_conflict_of_interest': 'No conflicts disclosed this year' },
  });

  const { audit, latestMinutes } = await pastBoardMeetings(c, { weekday: 4, hm: '18:00', location: 'Larkmoor Clubhouse', topics: ['Pond bank restoration bids were opened and tabulated.', 'The entry landscaping refresh is complete.', 'Playground mulch was replaced and the equipment inspected.', 'Street tree trimming begins on Heron Loop.', 'The clubhouse roof inspection found no deficiencies.', 'Gate camera upgrades were approved within budget.'] });
  await compliance(c, { docs: { '720_minutes_rolling_12m': latestMinutes } });
  const M = async (title, type, day, hm, noticeDay, agenda, docs = []) => {
    const [id] = await ins('meetings', { community_id: c.id, title, meeting_type: type, starts_at: at(day, hm), ends_at: at(day, '20:00'), location: 'Larkmoor Clubhouse', agenda, notice_posted_at: noticeDay === null ? null : at(noticeDay, '09:15'), created_at: at(-20) });
    for (const d of docs) await ins('meeting_documents', { community_id: c.id, meeting_id: id, document_id: d, attached_by: c.manager });
    if (noticeDay !== null) audit.push({ action: 'meeting_notice_posted', resource_type: 'meeting', resource_id: String(id), created_at: at(noticeDay, '09:15') });
  };
  await M('Architectural Review Committee', 'committee', dow(1, 4), '17:30', -5, 'Fence request, 118 Heron Loop\nSolar request, 817 Egret Way\nExterior paint requests');
  await M('Board Meeting', 'board', secondDow(0, 4) >= 2 ? secondDow(0, 4) : secondDow(1, 4), '18:00', -2, 'Approval of prior minutes\nTreasurer\'s report\nPond bank restoration award\nManager\'s report\nOpen forum');
  await M(`${YEAR + 1} Budget Meeting`, 'budget', dow(15, 4), '18:00', -5, `Proposed ${YEAR + 1} budget\nReserve contributions\nOwner comments\nVote to adopt`);
  await M('Annual Members\' Meeting', 'annual', dow(40, 4), '18:00', -3, 'Establish quorum\nPresident\'s report\nElection of directors\nOpen forum', [notice]);

  const anns = [
    ['Pond bank restoration: three bids received', '<p>Bids for the north pond bank restoration were opened at the last Board meeting. The Board will vote on the award at its next meeting.</p> <p>Work would take about three weeks and the Heron Loop walking path will stay open.</p>', true, -1, 'all', c.manager],
    ['Holiday lights and the yard of the month', '<p>Holiday decorations are welcome through January 10. The garden club will name the December yard of the month at the Board meeting.</p>', false, -4, 'all', president],
    [`${YEAR + 1} proposed budget posted`, '<p>The proposed budget is in Documents under Financial Records. The budget meeting is on the calendar.</p>', false, -5, 'owners_only', c.manager],
    ['Street tree trimming on Cypress Bend', '<p>Crews will trim street trees on Cypress Bend on Monday and Tuesday. Please park in your driveway both days.</p>', false, -9, 'all', c.manager],
    ['Clubhouse reservations are open for spring', '<p>You can now reserve the clubhouse and pavilion through the end of February.</p>', false, -16, 'all', c.manager],
    ['New architectural guidelines', '<p>The updated guidelines, including the new paint palette, are posted in Documents under Governing Documents.</p>', false, -205, 'owners_only', helen],
  ];
  const annIds = await ins('announcements', anns.map(([title, body, is_pinned, d, audience, by]) => ({ community_id: c.id, title, body, is_pinned, audience, published_by: by, published_at: at(d, '09:40'), created_at: at(d, '09:40'), updated_at: at(d, '09:40') })));
  annIds.slice(0, 4).forEach((id, n) => audit.push({ action: 'create', resource_type: 'announcement', resource_id: String(id), new_values: { title: anns[n][0] }, created_at: at(anns[n][3], '09:40'), user_id: anns[n][5] }));

  await dues(c, { title: 'Quarterly Assessment', description: 'Common areas, gatehouse, ponds and reserves.', cents: 41250, months: 3, lead: 14, behind: { [unit('122 Heron Loop')]: 1, [unit('225 Sandhill Court')]: 1, [unit('635 Cypress Bend')]: 2 } });
  await ins('reserve_assets', [['Clubhouse roof', 'roof', YEAR - 8, 25, 148_000, 52_000], ['Pool resurfacing', 'pool', YEAR - 7, 12, 92_000, 61_500], ['Private roads and paving', 'paving', YEAR - 10, 20, 684_000, 372_000], ['Entry gates and cameras', 'mechanical', YEAR - 3, 12, 74_000, 21_500], ['Perimeter wall', 'exterior', YEAR - 14, 30, 260_000, 128_000], ['Playground', 'other', YEAR - 6, 15, 88_000, 38_000]].map(([name, category, y, life, cost, held]) => ({ community_id: c.id, name, category, year_installed: y, useful_life_years: life, replacement_cost_cents: cost * 100, current_reserve_cents: held * 100 })));
  await ins('insurance_policies', [['property', 'Gulfline Property Insurance', 'GP-720-61155', '$3.2 million clubhouse and common structures', '$10,000', -160, 205, policy], ['liability', 'Gulfline Property Insurance', 'GL-720-61156', '$1 million per occurrence, $2 million aggregate', '$2,500', -160, 205, policy], ['umbrella', 'Harborstone Specialty', 'HU-72-30871', '$5 million', 'None', -160, 205, null]].map(([policy_type, carrier_name, policy_number, coverage_summary, deductible_summary, eff, exp, document_id]) => ({ community_id: c.id, policy_type, carrier_name, policy_number, coverage_summary, deductible_summary, effective_at: dateOnly(eff), expires_at: dateOnly(exp), agent_name: 'Lorraine Pike', agent_email: 'lorraine.pike@pikecoastal.example', agent_phone: '(941) 555-0190', document_id, created_by: c.manager })));
  const ct = await ins('contracts', [['Landscape Services', 'Palmetto Grounds Co.', 'Common area mowing, irrigation and plant replacement.', 84600, -260, 105, landscape, 'active', null], ['Pond Bank Restoration', 'To be awarded', 'North pond bank regrading, geotextile and native plantings.', 118000, 30, 90, bids, 'draft', -34], ['Pool Service', 'Bluewater Pool Care', 'Three visits a week and equipment checks.', 11400, -190, 175, null, 'active', null], ['Gatehouse and Patrol', 'Ridgeline Security', 'Evening gatehouse and weekend patrol.', 96200, -300, 38, null, 'active', null]].map(([title, vendor_name, description, contract_value, s, e, document_id, status, close]) => ({ community_id: c.id, title, vendor_name, description, contract_value, start_date: dateOnly(s), end_date: dateOnly(e), document_id, status, bidding_closes_at: close === null ? null : at(close, '17:00'), created_by: c.manager, created_at: at(Math.min(s, -50)) })));
  await ins('contract_bids', [['Greenline Shoreworks', 109800, 'Three-week schedule.'], ['Heartland Pond & Lake', 116400, 'Includes two-year plant warranty.'], ['Central Earthworks', 127250, 'Four-week schedule.']].map(([vendor_name, bid_amount, notes], n) => ({ contract_id: ct[1], community_id: c.id, vendor_name, bid_amount, notes, submitted_at: at(-40 + n), created_by: c.manager })));

  // ── violations: the hero of this community ──
  const vio = await ins('violations', [
    ['122 Heron Loop', of('126 Heron Loop').id, 'landscaping', 'Front lawn is mostly bare along the driveway and the hedge is over the sidewalk.', 'noticed', 'moderate', -13, { notice_date: dateOnly(-11) }],
    ['225 Sandhill Court', of('229 Sandhill Court').id, 'parking', 'Boat trailer parked on the driveway for more than 48 hours.', 'hearing_scheduled', 'moderate', -33, { notice_date: dateOnly(-28), hearing_date: at(dow(5, 2), '18:00'), hearing_location: 'Larkmoor Clubhouse' }],
    ['635 Cypress Bend', of('639 Cypress Bend').id, 'unauthorized_modification', 'Wood fence installed on the side yard without an approved architectural request.', 'hearing_scheduled', 'major', -41, { notice_date: dateOnly(-35), hearing_date: at(dow(16, 2), '18:00'), hearing_location: 'Larkmoor Clubhouse' }],
    ['450 Larkmoor Boulevard', grace, 'trash', 'Trash containers visible from the street between collection days.', 'reported', 'minor', -1, {}],
    ['837 Egret Way', of('833 Egret Way').id, 'noise', 'Construction before 8:00 a.m. on Sunday.', 'reported', 'minor', -3, {}],
    ['651 Cypress Bend', of('655 Cypress Bend').id, 'landscaping', 'Palm fronds down on the common path.', 'noticed', 'minor', -18, { notice_date: dateOnly(-16) }],
    ['118 Heron Loop', of('114 Heron Loop').id, 'landscaping', 'Mulch bed extends past the property line.', 'resolved', 'minor', -66, { notice_date: dateOnly(-64), resolution_date: at(-55), resolution_notes: 'Owner pulled the bed back to the line.' }],
    ['237 Sandhill Court', of('241 Sandhill Court').id, 'pet', 'Dog off leash at the playground.', 'resolved', 'moderate', -80, { notice_date: dateOnly(-78), resolution_date: at(-70), resolution_notes: 'Owner acknowledged the rule.' }],
    ['821 Egret Way', of('825 Egret Way').id, 'property_damage', 'Mailbox post leaning into the sidewalk.', 'dismissed', 'minor', -95, { resolution_date: at(-92), resolution_notes: 'Post belongs to the postal cluster and was repaired by the Association.' }],
  ].map(([n, by, category, description, status, severity, d, extra]) => ({ community_id: c.id, unit_id: unit(n), reported_by_user_id: by, category, description, status, severity, notice_date: null, hearing_date: null, hearing_location: null, resolution_date: null, resolution_notes: null, created_at: at(d, '11:15'), ...extra })));
  audit.push({ action: 'create', resource_type: 'violation', resource_id: String(vio[0]), created_at: at(-13, '11:15') }, { action: 'update', resource_type: 'violation', resource_id: String(vio[1]), old_values: { status: 'noticed' }, new_values: { status: 'hearing_scheduled' }, created_at: at(-20) });
  await ins('arc_submissions', [
    ['118 Heron Loop', grace, 'Black aluminum fence, rear yard', 'Five-foot black aluminum fence along the rear and side property lines, set back two feet from the drainage easement. Matches the profile in section 4 of the guidelines.', 'Fence or wall', 'under_review', -6, {}],
    ['817 Egret Way', of('817 Egret Way').id, 'Rooftop solar, south slope', 'Twenty-two panels on the rear south-facing slope. Conduit painted to match trim.', 'Solar panels', 'under_review', -9, {}],
    ['446 Larkmoor Boulevard', of('446 Larkmoor Boulevard').id, 'Exterior repaint', 'Body in Dune, trim in Shell, door in Cypress Green. All from the approved palette.', 'Painting / exterior color', 'submitted', -2, {}],
    ['209 Sandhill Court', of('209 Sandhill Court').id, 'Covered rear patio', 'Aluminum-roof pergola, 14 by 18 feet, attached at the rear wall.', 'Patio, deck or pergola', 'submitted', -4, {}],
    ['639 Cypress Bend', of('639 Cypress Bend').id, 'Paver driveway extension', 'Two-foot paver ribbon on each side of the existing driveway.', 'Driveway or walkway', 'approved', -29, { review_notes: 'Approved. Pavers match the sample on file.', decided_by_user_id: helen, decided_at: at(-21) }],
    ['118 Heron Loop', grace, 'Front door color', 'Repaint the front door in Cypress Green from the approved palette.', 'Painting / exterior color', 'approved', -120, { review_notes: 'Approved as submitted.', decided_by_user_id: helen, decided_at: at(-112) }],
    ['809 Egret Way', of('809 Egret Way').id, 'Tile roof replacement', 'Replace in kind with flat concrete tile, Weathered Gray.', 'Roof', 'approved', -47, { review_notes: 'Approved as submitted.', decided_by_user_id: helen, decided_at: at(-38) }],
    ['221 Sandhill Court', of('221 Sandhill Court').id, 'Front yard privacy wall', 'Six-foot masonry wall along the front sidewalk.', 'Fence or wall', 'denied', -58, { review_notes: 'Section 4.2 limits front yard walls to 30 inches. The proposed height is 72 inches. A 30-inch wall in the same location would conform.', rule_reference: 'Architectural Guidelines, section 4.2', decided_by_user_id: helen, decided_at: at(-49) }],
  ].map(([n, by, title, description, project_type, status, d, extra]) => ({ community_id: c.id, unit_id: unit(n), submitted_by_user_id: by, title, description, project_type, status, estimated_start_date: dateOnly(d + 40), estimated_completion_date: dateOnly(d + 70), review_notes: null, rule_reference: null, decided_by_user_id: null, decided_at: null, created_at: at(d, '10:45'), ...extra })));
  await ins('storm_damage_reports', [['118 Heron Loop', grace, 'Rear fence line', 'exterior', 'moderate', 'Oak limb fell across the rear fence line near the pond.', 'acknowledged'], ['434 Larkmoor Boulevard', president, 'Entry monument', 'common_area', 'moderate', 'Letters displaced and one light fixture down.', 'closed'], ['809 Egret Way', of('809 Egret Way').id, '809 Egret Way roof', 'roof', 'severe', 'Tile loss on the windward slope with an active leak.', 'closed'], ['623 Cypress Bend', andre, 'Cypress Bend sidewalk', 'other', 'minor', 'Debris blocking the sidewalk at the mail cluster.', 'closed']].map(([n, by, location_label, category, severity, description, status], k) => ({ community_id: c.id, unit_id: unit(n), reported_by: by, occurred_at: at(-61, '07:30'), location_label, category, severity, description, status, created_at: at(-60 + k, '09:20') })));

  // ── operations and amenities ──
  const vend = await ins('vendors', [['Palmetto Grounds Co.', '0161', ['Landscaping', 'Irrigation']], ['Bluewater Pool Care', '0162', ['Pool']], ['Ridgeline Security', '0163', ['Security', 'Gates']], ['Heartland Pond & Lake', '0164', ['Ponds']], ['Bright Spark Electric', '0165', ['Electrical']]].map(([company, p, specialties]) => ({ community_id: c.id, name: company, company, phone: `(863) 555-${p}`, email: `service@${company.toLowerCase().replace(/[^a-z]+/g, '')}.example`, specialties, is_active: true })));
  const mr = await ins('maintenance_requests', [['118 Heron Loop', grace, 'Street light out at the Heron Loop curve', 'The light by the walking path entrance has been out since Saturday.', 'in_progress', 'normal', 'electrical', -3], ['623 Cypress Bend', andre, 'Irrigation head spraying the sidewalk', 'One head by the mail cluster points at the walkway.', 'acknowledged', 'low', 'plumbing', -2], ['446 Larkmoor Boulevard', of('446 Larkmoor Boulevard').id, 'Gate keypad slow to respond', 'It sometimes takes two or three tries.', 'submitted', 'normal', 'electrical', -1], ['118 Heron Loop', grace, 'Fountain off at the north pond', 'The fountain has not run since Friday.', 'resolved', 'low', 'general', -15], ['213 Sandhill Court', helen, 'Loose bench slat at the playground', 'Second bench from the swings.', 'resolved', 'normal', 'general', -8], ['809 Egret Way', of('809 Egret Way').id, 'Pothole near the mail cluster', null, 'resolved', 'high', 'general', -22]].map(([n, by, title, description, status, priority, category, d]) => ({ community_id: c.id, unit_id: unit(n), unit_label: n, submitted_by_id: by, title, description: description ?? 'About a foot across and getting wider.', status, priority, category, assigned_to_id: status === 'submitted' ? null : c.manager, resolution_description: status === 'resolved' ? 'Repaired and checked by the manager.' : null, resolution_date: status === 'resolved' ? at(d + 3) : null, created_at: at(d, '15:05'), updated_at: at(d, '16:30') })));
  await ins('maintenance_comments', [[mr[0], c.manager, 'Reported to Bright Spark Electric. They are scheduled for Thursday.', -2], [mr[0], grace, 'Thank you. The path is dark in the evening, so this helps.', -2]].map(([request_id, user_id, text, d], k) => ({ community_id: c.id, request_id, user_id, text, is_internal: false, created_at: at(d, `1${k}:30`) })));
  await ins('work_orders', [['Street light repair, Heron Loop', 4, 'medium', 'assigned', -2], ['Irrigation head, Cypress Bend', 0, 'low', 'in_progress', -2], ['Fountain service, north pond', 3, 'medium', 'created', -1], ['Pool pump seal', 1, 'high', 'completed', -12], ['Gate arm alignment', 2, 'high', 'closed', -24]].map(([title, v, priority, status, d]) => ({ community_id: c.id, title, vendor_id: vend[v], assigned_by_user_id: c.manager, priority, status, sla_response_hours: 24, sla_completion_hours: 120, assigned_at: status === 'created' ? null : at(d, '10:00'), started_at: ['in_progress', 'completed', 'closed'].includes(status) ? at(d, '13:00') : null, completed_at: ['completed', 'closed'].includes(status) ? at(d + 2) : null, closed_at: status === 'closed' ? at(d + 3) : null, created_at: at(d, '09:00') })));
  const am = await ins('amenities', [['Clubhouse Great Room', 'Seats 80, with kitchen and patio.', '400 Larkmoor Boulevard', 80, { minDurationMinutes: 60, maxDurationMinutes: 300, advanceBookingDays: 90 }], ['Lakeside Pavilion', 'Covered pavilion with grills.', 'North pond', 40, { minDurationMinutes: 60, maxDurationMinutes: 240, advanceBookingDays: 60 }], ['Tennis Court 1', 'Lighted hard court.', 'Clubhouse', 4, { minDurationMinutes: 60, maxDurationMinutes: 120, advanceBookingDays: 14 }], ['Tennis Court 2', 'Lighted hard court, pickleball lines.', 'Clubhouse', 8, { minDurationMinutes: 60, maxDurationMinutes: 120, advanceBookingDays: 14 }]].map(([name, description, location, capacity, booking_rules]) => ({ community_id: c.id, name, description, location, capacity, booking_rules, is_bookable: true })));
  await ins('amenity_reservations', [[0, grace, '118 Heron Loop', 11, '13:00', '17:00', 'Graduation party'], [1, of('182 Heron Loop').id, of('182 Heron Loop').unit.number, 4, '11:00', '14:00', null], [2, helen, '213 Sandhill Court', 1, '08:00', '09:30', null], [3, of('245 Sandhill Court').id, of('245 Sandhill Court').unit.number, 2, '17:30', '19:00', null], [2, grace, '118 Heron Loop', 4, '08:00', '09:00', null]].map(([a, user_id, n, d, s, e, notes]) => ({ community_id: c.id, amenity_id: am[a], user_id, unit_id: unit(n), start_time: at(d, s), end_time: at(d, e), notes, status: 'confirmed' })));

  // ── board ──
  const everyone = [grace, president, helen, ...people.map((p) => p.id)];
  const optSets = [['Natural trail', 'Dog park', 'Community garden'], ['Yes', 'No', 'No preference'], ['Food trucks', 'Movie on the lawn', 'Potluck']];
  const polls = await ins('polls', [['What should we do with the north parcel?', 'The Board is gathering ideas before asking for design proposals. Pick the one your household would use most.', 12, true, -6], ['Extend clubhouse hours to 10:00 p.m. on weekends?', null, 5, true, -9], ['Spring social', null, -50, false, -70]].map(([title, description, end, is_active, d], p) => ({ community_id: c.id, title, description, poll_type: 'single_choice', options: optSets[p], ends_at: at(end, '17:00'), created_by_user_id: president, is_active, created_at: at(d) })));
  const votes = [];
  polls.forEach((poll_id, p) => [c.manager, ...everyone].forEach((user_id, k) => { if (k === 0 || (k === 1 && p === 0) || (k === 2 && p === 0) || (k > 2 && (k * 7 + p) % 10 < 6)) votes.push({ community_id: c.id, poll_id, user_id, selected_options: [optSets[p][[0, 1, 0, 0, 2, 1, 0, 1][k % 8]]], created_at: at([-5, -8, -68][p], '17:00') }); }));
  await ins('poll_votes', votes);
  const th = await ins('forum_threads', [['Garden club seed swap, Saturday at 9', 'Bring what you have saved and take what you need. Coffee at the pavilion.', of('245 Sandhill Court').id, false, -2], ['Lost cat on Egret Way, found safe', 'Thank you to everyone who looked. Biscuit is home.', of('813 Egret Way').id, false, -4], ['Read first: forum guidelines', 'Please keep posts neighborly. Repairs go through Operations so nothing gets missed.', c.manager, true, -220], ['Bike train to the elementary school', 'We leave from the clubhouse at 7:20 a.m. All grades welcome, parents too.', grace, false, -7]].map(([title, body, author_user_id, is_pinned, d]) => ({ community_id: c.id, title, body, author_user_id, is_pinned, created_at: at(d, '08:20'), updated_at: at(d, '08:20') })));
  await ins('forum_replies', [[th[0], 'I have plenty of milkweed to share.', grace, -1], [th[0], 'We will bring two flats of basil.', helen, -1], [th[1], 'So glad!', of('150 Heron Loop').id, -3], [th[3], 'Two more from Sandhill Court starting Monday.', of('217 Sandhill Court').id, -6], [th[3], 'Wonderful idea.', president, -6]].map(([thread_id, body, author_user_id, d], k) => ({ community_id: c.id, thread_id, body, author_user_id, created_at: at(d, `0${8 + (k % 2)}:4${k}`) })));

  const all = await sql`select ur.user_id, u.email, u.phone from user_roles ur join users u on u.id = ur.user_id where ur.community_id = ${c.id}`;
  for (const [title, body, severity, d] of [['Main gate closed for repair', 'The Larkmoor Boulevard gate is closed until 5:00 p.m. Please use the Cypress Bend gate.', 'urgent', -24], ['Tropical storm watch: secure your property', 'Bring in loose items and clear street drains. The clubhouse will open as a cooling station if power is lost.', 'emergency', -62]]) {
    const [b] = await ins('emergency_broadcasts', { community_id: c.id, title, body, severity, target_audience: 'all', channels: 'email', recipient_count: all.length, sent_count: all.length, delivered_count: all.length, failed_count: 0, initiated_by: c.manager, initiated_at: at(d, '14:00'), completed_at: at(d, '14:02'), created_at: at(d, '14:00') });
    await ins('emergency_broadcast_recipients', all.map((r) => ({ community_id: c.id, broadcast_id: b, user_id: r.user_id, email: r.email, phone: r.phone, sms_status: 'skipped', email_status: 'sent', email_sent_at: at(d, '14:01') })));
  }

  const F = (id, type, signerRole, x, y, w, h, label) => ({ id, type, signerRole, page: 0, x, y, width: w, height: h, required: true, label });
  const tpl = [];
  for (const [name, template_type, description, schema] of [['Clubhouse Rental Agreement', 'custom', 'Reserves the clubhouse and sets the deposit and cleanup terms.', { version: 1, signerRoles: ['owner'], fields: [F('name', 'text', 'owner', 12, 42, 36, 4, 'Owner name'), F('day', 'date_entry', 'owner', 54, 42, 20, 4, 'Event date'), F('sig', 'signature', 'owner', 12, 66, 36, 7, 'Signature'), F('date', 'date', 'owner', 54, 68, 20, 4, 'Date signed')] }], ['Annual Meeting Proxy', 'proxy', 'Names a proxy holder to vote at the annual members\' meeting.', { version: 1, signerRoles: ['owner'], fields: [F('name', 'text', 'owner', 12, 42, 36, 4, 'Owner name'), F('sig', 'signature', 'owner', 12, 66, 36, 7, 'Signature')] }]]) {
    const path = `communities/${c.id}/esign-templates/showcase-${name.toLowerCase().replace(/[^a-z]+/g, '-')}.pdf`;
    await upload(path, await makePdf(c, name, [['Agreement', description], ['Terms', 'The signer has read this form and agrees to its terms. The Association keeps a signed copy with its official records.']]));
    const [id] = await ins('esign_templates', { community_id: c.id, external_id: randomUUID(), name, description, source_document_path: path, template_type, fields_schema: schema, status: 'active', created_by: c.manager, created_at: at(-150) });
    tpl.push({ id, path, schema });
  }
  for (const [t, subject, status, d, uid, name, st] of [[0, 'Clubhouse rental, 118 Heron Loop', 'pending', -1, grace, 'Grace Lindqvist', 'pending'], [1, `Proxy for the ${YEAR + 1} annual meeting`, 'pending', -2, of('146 Heron Loop').id, of('146 Heron Loop').name, 'opened'], [0, 'Clubhouse rental, 446 Larkmoor Boulevard', 'completed', -19, of('446 Larkmoor Boulevard').id, of('446 Larkmoor Boulevard').name, 'completed']]) {
    const [sid] = await ins('esign_submissions', { community_id: c.id, template_id: tpl[t].id, external_id: randomUUID(), status, fields_schema: tpl[t].schema, source_document_path: tpl[t].path, send_email: false, signing_order: 'parallel', message_subject: subject, message_body: 'Please review and sign.', expires_at: at(d + 30), completed_at: status === 'completed' ? at(d + 2) : null, created_by: c.manager, created_at: at(d, '10:00') });
    await ins('esign_signers', { community_id: c.id, submission_id: sid, external_id: randomUUID(), user_id: uid, email: `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`, name, role: 'owner', slug: randomUUID(), status: st, opened_at: st === 'pending' ? null : at(d + 1), completed_at: st === 'completed' ? at(d + 1, '16:20') : null });
    await ins('esign_events', { community_id: c.id, submission_id: sid, event_type: 'created', event_data: {}, created_at: at(d, '10:00') });
  }

  const note = (user_id, category, title, body, d, read, url) => ({ community_id: c.id, user_id, category, title, body, action_url: url, source_type: category, source_id: randomUUID(), priority: 'normal', read_at: read ? at(d, '18:00') : null, created_at: at(d, '10:20') });
  for (const u of [c.manager, president, helen, grace, andre]) await ins('notifications', [note(u, 'announcement', anns[0][0], 'The Board will vote on the award at its next meeting.', -1, false, `/announcements/${annIds[0]}?communityId=${c.id}`), note(u, 'meeting', 'Notice: Annual Members\' Meeting', `${longDate(dow(40, 4))} at 6:00 p.m., Larkmoor Clubhouse`, -3, false, `/communities/${c.id}/meetings`), note(u, 'document', `Proposed Annual Budget ${YEAR + 1} posted`, 'Filed under Financial Records.', -5, true, `/communities/${c.id}/documents`)]);
  for (const [id, d] of [[notice, -3], [bids, -34], [stmt.id, stmt.posted], [policy, -160], [budget, -316], [retention, -290]]) audit.push({ action: 'create', resource_type: 'document', resource_id: String(id), created_at: at(d, '10:20') });
  await writeAudit(c, audit);
  await website(c, [
    ['hero', { photos: [{ alt: 'A street lined with live oaks', stock: 'oak-avenue' }], headline: 'Welcome to {{name}}', subtitle: '{{units}} homes in {{city}}. Meeting notices, news and community records, all in one place.' }],
    ['text', { heading: 'A neighborhood among the oaks', body: 'Larkmoor Preserve is a community of 118 homes around three ponds and a mile of shaded walking path, with a clubhouse at its center.' }],
    ['announcements', { limit: 3 }],
    ['meetings', { limit: 5 }],
    ['amenities', { heading: 'Amenities', items: [{ name: 'Clubhouse Great Room', description: 'Seats 80, with a kitchen and patio.' }, { name: 'Lakeside Pavilion', description: 'Covered, with grills, on the north pond.' }, { name: 'Tennis and pickleball', description: 'Two lighted courts.' }, { name: 'Walking path', description: 'One mile around the ponds.' }] }],
    ['documents', { limit: 5, includeCategories: ['budget', 'minutes', 'financial', 'rules', 'other'] }],
    ['board', { heading: 'Board of Directors' }],
    ['faq', { heading: 'Common questions', items: [{ question: 'How do I request an exterior change?', answer: 'Sign in and open ARC Requests. The committee meets every month.' }, { question: 'When are assessments due?', answer: `Every three months, on day ${dueDates(3, 14).dueDay}.` }] }],
    ['contact', { showBoard: true, showManagement: true }],
  ]);
  await setOnboardingDone(c);
  return c;
}
