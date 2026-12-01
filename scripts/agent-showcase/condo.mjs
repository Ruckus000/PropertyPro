// Marlowe Key Condominium: a fictional 72-unit §718 association in Sarasota.
import { rgb } from 'pdf-lib';
import { randomUUID } from 'node:crypto';
import { addDoc, addResident, at, dateOnly, dow, ins, longDate, makePdf, minutesAgo, persona, residentsByUnit, secondDow, sql, upload, YEAR } from './lib.mjs';
import { audit as writeAudit, compliance, dues, dueDates, pastBoardMeetings, setOnboardingDone, setupCommunity, statements, website } from './common.mjs';

export async function seedCondo() {
  const c = { slug: 'agent-marlowe-key', key: 'mk', legalName: 'Marlowe Key Condominium Association, Inc.', address1: '1200 Marlowe Key Drive', city: 'Sarasota', zip: '34236', areaCode: '941', pdfColor: rgb(0.043, 0.31, 0.361) };
  await setupCommunity(c, {
    name: 'Marlowe Key Condominium', short_name: 'Marlowe Key', unit_count: 72, office_hours: 'Monday to Friday, 9:00 a.m. to 4:30 p.m.',
    contact_name: 'Dana Whitfield', contact_email: 'office@marlowekey.example', contact_phone: '(941) 555-0142', subscription_plan: 'professional',
  });

  // ── people ──
  c.manager = await persona(c, 'dana.whitfield', { title: 'Community Manager', name: 'Dana Whitfield', phone: '+19415550142' });
  const president = await persona(c, 'marcus.ellery', { title: 'Board President', name: 'Marcus Ellery', phone: '+19415550118' });
  const treasurer = await persona(c, 'priya.raman', { title: 'Treasurer', name: 'Priya Raman', phone: '+19415550127' });
  const elena = await persona(c, 'elena.vasquez', { title: 'Owner', name: 'Elena Vasquez', phone: '+19415550163' });
  const jordan = await persona(c, 'jordan.blake', { title: 'Tenant', name: 'Jordan Blake', phone: '+19415550171' });

  const unitRows = [];
  for (let f = 2; f <= 10; f += 1) for (let s = 1; s <= 8; s += 1) {
    const corner = s === 1 || s === 8;
    unitRows.push({ community_id: c.id, unit_number: `${f}0${s}`, building: 'Bay Tower', floor: f, bedrooms: corner ? 3 : 2, bathrooms: 2, sqft: corner ? 1840 : s % 2 ? 1320 : 1260, occupancy: 'owner_occupied', occupancy_confirmed_at: at(-40) });
  }
  const uids = await ins('units', unitRows);
  c.units = uids.map((id, i) => ({ id, number: unitRows[i].unit_number }));
  const unit = (n) => c.units.find((u) => u.number === n).id;
  const assign = async (userId, number, owner) => {
    await sql`update user_roles set unit_id = ${unit(number)} where user_id = ${userId} and community_id = ${c.id}`;
    if (owner) await sql`update units set owner_user_id = ${userId} where id = ${unit(number)}`;
  };
  await assign(elena, '804', true); await assign(president, '1001', true); await assign(treasurer, '605', true);
  await assign(jordan, '307', false);
  c.heroUnit = unit('804');
  const people = [];
  const reserved = new Set(['804', '1001', '605', '307']);
  let i = 0;
  for (const u of c.units) {
    if (reserved.has(u.number)) continue;
    i += 1;
    if (i % 17 === 0) { await sql`update units set occupancy = 'vacant' where id = ${u.id}`; }
    const owner = await addResident(c, i, { owner: true });
    await assign(owner.id, u.number, true);
    people.push({ ...owner, unit: u });
    if (i % 6 === 0 && i % 17 !== 0) {
      const tenant = await addResident(c, i + 100, { owner: false });
      await assign(tenant.id, u.number, false);
      await sql`update units set occupancy = 'rented' where id = ${u.id}`;
    }
  }
  const investor = await addResident(c, 250, { owner: true });
  await assign(investor.id, '307', true);
  await sql`update units set occupancy = 'rented' where id = ${unit('307')}`;
  const of = residentsByUnit(people);
  // Three more directors.
  for (const [p, t] of [[of('302'), 'Vice President'], [of('506'), 'Secretary'], [of('807'), 'Director']]) {
    await sql`update user_roles set designation = 'board_member', display_title = ${t} where user_id = ${p.id} and community_id = ${c.id}`;
  }
  await ins('unit_occupants', [
    { community_id: c.id, unit_id: unit('804'), full_name: 'Mateo Vasquez', is_owner_household: true },
    { community_id: c.id, unit_id: unit('307'), full_name: 'Casey Blake', is_owner_household: false },
  ]);

  // ── records ──
  const D = (title, category, posted, extra = {}) => addDoc(c, { title, category, posted, ...extra });
  const decl = await D('Declaration of Condominium', 'Governing Documents', -318, { subtitle: 'Recorded in the Public Records of Sarasota County', publicAccess: true, sections: [['Submission statement', 'The Developer submits the land and improvements described in Exhibit A to the condominium form of ownership under Chapter 718, Florida Statutes.'], ['Definitions', 'Terms used in this Declaration have the meanings given in Chapter 718 unless the context requires otherwise.'], ['Units and common elements', 'The Condominium contains seventy-two residential units located on nine floors, together with the common elements appurtenant to them.'], ['Maintenance', 'The Association maintains, repairs and replaces the common elements. Each owner maintains the interior of the unit.'], ['Insurance', 'The Association maintains property insurance on all portions of the condominium property as required by section 718.111(11), Florida Statutes.']] });
  const bylaws = await D('Bylaws and Amendments', 'Governing Documents', -318, { publicAccess: true });
  const articles = await D('Articles of Incorporation', 'Governing Documents', -318);
  const rules = await D('Rules and Regulations', 'Governing Documents', -214, { sections: [['Quiet hours', 'Quiet hours are observed from 10:00 p.m. to 8:00 a.m. every day.'], ['Pool and deck', 'The pool is open from dawn to dusk. Glass containers are not permitted on the pool deck.'], ['Balconies', 'Items must be removed from balconies when a hurricane watch is issued for Sarasota County.'], ['Guests and parking', 'Guests register at the front desk. Guest parking is limited to seven consecutive nights.'], ['Pets', 'Each unit may keep up to two domestic pets. Pets are leashed in all common areas.']] });
  const qa = await D('Question and Answer Sheet', 'Governing Documents', -300);
  const budget = await D(`Adopted Annual Budget ${dateOnly(-316).slice(0, 4)}`, 'Financial Records', -316, { publicAccess: true, sections: [['Operating income', 'Maintenance assessments, $505,440. Other income, $14,200.'], ['Operating expenses', 'Insurance, $168,900. Utilities, $74,300. Elevator service, $22,320. Landscaping, $31,800. Management and payroll, $128,600.'], ['Reserve contributions', 'Roof, $18,000. Elevators, $14,500. Painting and waterproofing, $22,000. Structure, $26,000.'], ['Adoption', 'This budget was adopted by the Board of Directors at a properly noticed budget meeting.']] });
  await D(`Proposed Annual Budget ${YEAR + 1}`, 'Financial Records', -2, { publicAccess: true });
  const report = await D(`Annual Financial Report ${Number(dateOnly(-232).slice(0, 4)) - 1}`, 'Financial Records', -232);
  const stmt = await statements(c);
  const ins1 = await D('Property Insurance Policy', 'Insurance', -182);
  const ins2 = await D('Windstorm Policy Declarations', 'Insurance', -182);
  const ins3 = await D('Flood Policy Declarations', 'Insurance', -150);
  const ins4 = await D('General Liability Certificate', 'Insurance', -150);
  const contractsList = await D('List of Executory Contracts', 'Contracts', -58);
  const elev = await D('Elevator Service Agreement', 'Contracts', -285);
  const land = await D('Landscape Maintenance Agreement', 'Contracts', -240);
  const bids = await D('Exterior Painting Bids Summary', 'Contracts', -24);
  const milestone = await D('Milestone Inspection Report, Phase One', 'Inspection Reports', -120, { subtitle: 'Prepared by a licensed Florida engineer' });
  const sirs = await D('Structural Integrity Reserve Study', 'Inspection Reports', -96, { subtitle: 'Visual inspection and 30-year reserve schedule' });
  const permit = await D('Building Permit: Seawall Cap Repair', 'Inspection Reports', -70);
  const wind = await D('Wind Mitigation Inspection', 'Inspection Reports', -140);
  const certs = await D('Director Certifications', 'Meeting Records', -47);
  const noticeDoc = await D('Notice of Budget Meeting', 'Meeting Records', -2, { publicAccess: true, sections: [['Notice', `The Board of Directors will hold a budget meeting on ${longDate(dow(15, 4))} at 6:30 p.m. in the Bayview Room.`], ['Purpose', `To consider and adopt the proposed operating and reserve budget for ${YEAR + 1}.`], ['Attendance', 'All unit owners may attend and may speak on any designated agenda item.']] });
  await D('Annual Members\' Meeting Minutes', 'Meeting Records', -300);
  const agenda = await D('Board Meeting Agenda', 'Meeting Records', -1);
  await D('Welcome Packet for New Owners', 'Correspondence', -45);
  await D('Hurricane Preparedness Guide', 'Correspondence', -175);

  await compliance(c, {
    docs: {
      '718_declaration': { id: decl, posted: -318 }, '718_bylaws': { id: bylaws, posted: -318 }, '718_articles': { id: articles, posted: -318 },
      '718_rules': { id: rules, posted: -214 }, '718_qa_sheet': { id: qa, posted: -300 }, '718_budget': { id: budget, posted: -316 },
      '718_financial_report': { id: report, posted: -232 }, '718_monthly_statements': stmt,
      '718_meeting_notices': { id: noticeDoc, posted: -2 },
      '718_insurance': { id: ins1, posted: -182 }, '718_director_certifications': { id: certs, posted: -47 }, '718_contracts': { id: contractsList, posted: -58 }, '718_bids': { id: bids, posted: -24 },
      '718_inspection_reports': { id: milestone, posted: -120 }, '718_sirs': { id: sirs, posted: -96 }, '718_building_permits': { id: permit, posted: -70 },
    },
    pending: { '718_affidavits': 5 },
    na: { '718_conflict_contracts': 'No contracts with a director or officer interest', '718_conflict_of_interest': 'No conflicts disclosed this year', '718_video_recordings': 'Meetings are held in person' },
  });

  // ── meetings ──
  const { audit, latestMinutes } = await pastBoardMeetings(c, { weekday: 3, hm: '18:30', location: 'Bayview Room, Lobby Level', topics: ['Elevator modernization is on schedule; cab two returns to service this month.', 'The seawall cap repair permit was issued and posted.', 'Pool deck pavers were resealed and the furniture order was placed.', 'The lobby air handler was replaced under warranty.', 'Hurricane shutters were inspected on all nine floors.', 'Three exterior painting bids were received before the closing date.'] });
  await compliance(c, { docs: { '718_minutes_rolling_12m': latestMinutes } });
  const M = async (title, type, day, hm, notice, agendaText, docs = []) => {
    const [id] = await ins('meetings', { community_id: c.id, title, meeting_type: type, starts_at: at(day, hm), ends_at: at(day, hm === '10:00' ? '11:00' : '20:00'), location: 'Bayview Room, Lobby Level', agenda: agendaText, notice_posted_at: notice === null ? null : at(notice, '09:15'), created_at: at(-20) });
    for (const d of docs) await ins('meeting_documents', { community_id: c.id, meeting_id: id, document_id: d, attached_by: c.manager });
    if (notice !== null) audit.push({ action: 'meeting_notice_posted', resource_type: 'meeting', resource_id: String(id), created_at: at(notice, '09:15') });
    return id;
  };
  await M('Finance Committee', 'committee', dow(1, 4), '10:00', -4, 'Review November statements\nReserve contribution schedule');
  await M('Board Meeting', 'board', secondDow(0, 3) >= 2 ? secondDow(0, 3) : secondDow(1, 3), '18:30', -1, 'Call to order\nApproval of prior minutes\nTreasurer\'s report\nExterior painting contract award\nElevator modernization update\nOpen forum', [agenda]);
  await M(`${YEAR + 1} Budget Meeting`, 'budget', dow(15, 4), '18:30', -2, `Proposed ${YEAR + 1} operating budget\nReserve schedule and SIRS funding plan\nOwner comments\nVote to adopt`, [noticeDoc]);
  await M('Annual Members\' Meeting', 'annual', dow(46, 3), '18:30', null, 'Establish quorum\nPresident\'s report\nElection of directors\nOpen forum');

  // ── announcements ──
  const anns = [
    ['Exterior painting begins in January', '<p>The Board received three bids for the Bay Tower painting project and will vote on the award at its next meeting.</p> <p>Work is planned to start the second week of January on the east elevation. Please plan to clear balconies two days before your stack is scheduled. A stack-by-stack calendar will be posted here as soon as the contract is signed.</p>', true, -1, 'all', c.manager],
    [`${YEAR + 1} proposed budget is ready to review`, `<p>The proposed operating and reserve budget for ${YEAR + 1} is posted in Documents under Financial Records.</p> <p>The budget meeting is on the calendar, and every owner is welcome to attend and speak.</p>`, false, -2, 'owners_only', treasurer],
    ['Elevator two returns to service', '<p>Thank you for your patience. Elevator two passed its state inspection and is back in service. Elevator one will be modernized in the spring.</p>', false, -6, 'all', c.manager],
    ['Holiday lighting and lobby gathering', '<p>Join your neighbors in the lobby for the holiday lighting. Light refreshments will be served in the Bayview Room from 5:30 to 7:30 p.m.</p>', false, -8, 'all', president],
    ['Pool deck closed Thursday morning', '<p>The pool deck will be closed from 8:00 a.m. to noon on Thursday while the pavers are resealed.</p>', false, -12, 'all', c.manager],
    ['Welcome back, seasonal residents', '<p>Please stop by the office to update your vehicle information and emergency contacts for the season.</p>', false, -27, 'all', c.manager],
    ['Structural integrity reserve study posted', '<p>The completed study and its 30-year funding schedule are available in Documents under Inspection Reports.</p>', false, -96, 'owners_only', president],
  ];
  const annIds = await ins('announcements', anns.map(([title, body, is_pinned, d, audience, by]) => ({ community_id: c.id, title, body, is_pinned, audience, published_by: by, published_at: at(d, '09:40'), created_at: at(d, '09:40'), updated_at: at(d, '09:40') })));
  annIds.slice(0, 5).forEach((id, n) => audit.push({ action: 'create', resource_type: 'announcement', resource_id: String(id), new_values: { title: anns[n][0] }, created_at: at(anns[n][3], '09:40'), user_id: anns[n][5] }));

  // ── finance ──
  const { specialId } = await dues(c, { title: 'Monthly Maintenance', description: 'Operating expenses, insurance and reserve contributions.', cents: 58500, months: 1, lead: 9, behind: { [unit('206')]: 1, [unit('403')]: 2, [unit('708')]: 1, [unit('905')]: 3 }, special: { title: 'Seawall Cap Repair', description: 'One-time special assessment approved by the Board.', cents: 120000, due: -78 } });

  // ── reserves and insurance ──
  await ins('reserve_assets', [
    ['Roof membrane', 'roof', YEAR - 9, 20, 612_000, 318_000], ['Building structure and seawall', 'structure', YEAR - 30, 50, 1_450_000, 742_000],
    ['Elevators (2)', 'elevator', YEAR - 18, 25, 486_000, 334_000], ['Exterior paint and waterproofing', 'exterior', YEAR - 7, 8, 298_000, 276_500],
    ['Pool and deck surface', 'pool', YEAR - 5, 15, 164_000, 61_000], ['Parking deck and paving', 'paving', YEAR - 11, 20, 238_000, 141_000],
    ['Fire protection and pumps', 'mechanical', YEAR - 12, 25, 205_000, 98_000], ['Windows and common doors', 'exterior', YEAR - 6, 30, 372_000, 82_000],
  ].map(([name, category, y, life, cost, held]) => ({ community_id: c.id, name, category, year_installed: y, useful_life_years: life, replacement_cost_cents: cost * 100, current_reserve_cents: held * 100 })));
  await ins('insurance_policies', [
    ['property', 'Gulfline Property Insurance', 'GP-718-40218', '$28.4 million replacement cost', '$25,000 all other perils', -182, 183, ins1], ['wind', 'Seaward Wind Mutual', 'SW-22-90417', '$28.4 million named storm', '3% hurricane', -182, 183, ins2],
    ['flood', 'Coastal Flood Underwriters', 'CF-18-55120', '$18.0 million building', '$50,000 per building', -150, 215, ins3], ['liability', 'Gulfline Property Insurance', 'GL-718-40219', '$1 million per occurrence, $2 million aggregate', '$2,500', -318, 47, ins4],
    ['umbrella', 'Harborstone Specialty', 'HU-71-20033', '$10 million', 'None', -150, 215, null],
  ].map(([policy_type, carrier_name, policy_number, coverage_summary, deductible_summary, eff, exp, document_id]) => ({ community_id: c.id, policy_type, carrier_name, policy_number, coverage_summary, deductible_summary, effective_at: dateOnly(eff), expires_at: dateOnly(exp), agent_name: 'Lorraine Pike', agent_email: 'lorraine.pike@pikecoastal.example', agent_phone: '(941) 555-0190', document_id, created_by: c.manager })));
  await ins('wind_mitigation_reports', { community_id: c.id, document_id: wind, form_type: 'mit_bt_iii', form_version: '2026_04', building_label: 'Bay Tower', inspected_at: dateOnly(-140), expires_at: dateOnly(-140 + 1826), inspector_name: 'Curtis Hale, P.E.', created_by: c.manager });

  // ── contracts and bids ──
  const ct = await ins('contracts', [
    ['Elevator Service Agreement', 'Summit Lift Services', 'Monthly service, testing and 24-hour response for two elevators.', 22320, -285, 445, elev, 'active', null],
    ['Landscape Maintenance', 'Palmetto Grounds Co.', 'Weekly grounds care, irrigation checks and seasonal color.', 31800, -240, 41, land, 'active', null],
    ['Exterior Painting and Waterproofing', 'To be awarded', 'Full-building painting, sealant replacement and balcony coating.', 298000, 40, 160, bids, 'draft', -24],
    ['Pool Service', 'Bluewater Pool Care', 'Three visits a week, chemicals and equipment checks.', 14400, -190, 175, null, 'active', null],
    ['Fire Alarm Monitoring', 'Sentinel Life Safety', 'Central station monitoring and annual inspection.', 9600, -330, 400, null, 'active', null],
    ['Janitorial Services', 'Brightway Building Care', 'Daily lobby, corridor and amenity cleaning.', 46200, -300, 65, null, 'active', null],
  ].map(([title, vendor_name, description, contract_value, s, e, document_id, status, close]) => ({ community_id: c.id, title, vendor_name, description, contract_value, start_date: dateOnly(s), end_date: dateOnly(e), document_id, status, bidding_closes_at: close === null ? null : at(close, '17:00'), created_by: c.manager, created_at: at(Math.min(s, -50)) })));
  const bidIds = await ins('contract_bids', [['Suncoast Painting Group', 289500, 'Ten-year coating warranty. 14-week schedule.'], ['Bayline Restoration', 304750, 'Includes concrete patching allowance.'], ['Tri-County Coatings', 318200, 'Seven-year warranty. 12-week schedule.']].map(([vendor_name, bid_amount, notes], n) => ({ contract_id: ct[2], community_id: c.id, vendor_name, bid_amount, notes, submitted_at: at(-30 + n * 2), created_by: c.manager })));
  audit.push({ action: 'create', resource_type: 'contract_bid', resource_id: String(bidIds[0]), new_values: { vendorName: 'Suncoast Painting Group' }, created_at: at(-30) });

  // ── operations ──
  const vend = await ins('vendors', [
    ['Summit Lift Services', 'Andrea Cole', '0151', ['Elevators']], ['Palmetto Grounds Co.', 'Miguel Santos', '0152', ['Landscaping', 'Irrigation']], ['Bluewater Pool Care', 'Kim Hollis', '0153', ['Pool']],
    ['Harbor Plumbing & Drain', 'Stan Rivers', '0154', ['Plumbing']], ['Coastline Air & Heat', 'Dee Marlin', '0155', ['HVAC']], ['Brightway Building Care', 'Rosa Nunez', '0156', ['Janitorial']], ['Sentinel Life Safety', 'Owen Tate', '0157', ['Fire safety', 'Electrical']],
  ].map(([company, name, p, specialties]) => ({ community_id: c.id, name: company, company: name, phone: `(941) 555-${p}`, email: `service@${company.toLowerCase().replace(/[^a-z]+/g, '')}.example`, specialties, is_active: true })));
  const mr = await ins('maintenance_requests', [
    ['804', elena, 'Balcony slider does not lock', 'The latch on the bayside sliding door catches but does not lock. It started after last week\'s wind.', 'in_progress', 'high', 'general', -2],
    ['307', jordan, 'Kitchen faucet dripping', 'Slow drip from the base of the faucet. A towel is keeping the cabinet dry for now.', 'acknowledged', 'normal', 'plumbing', -1],
    ['502', of('502').id, 'Air conditioning not cooling', 'The thermostat is set to 74 and the unit is holding at 81.', 'in_progress', 'urgent', 'hvac', -1],
    ['1003', of('1003').id, 'Hallway light out near 1003', 'Two of the corridor fixtures outside our door are out.', 'submitted', 'low', 'electrical', 0],
    ['608', of('608').id, 'Water stain on guest bath ceiling', 'A small stain appeared near the vent. It is dry to the touch.', 'acknowledged', 'high', 'plumbing', -3],
    ['204', of('204').id, 'Garage door opener slow to respond', 'It takes three or four presses for the gate to open.', 'submitted', 'normal', 'electrical', -4],
    ['707', of('707').id, 'Trash chute door sticking on 7', 'The door does not close all the way.', 'resolved', 'normal', 'general', -9],
    ['903', of('903').id, 'Loose railing cap on balcony', 'The end cap on the railing has come loose.', 'resolved', 'high', 'general', -14],
    ['804', elena, 'Guest parking gate code', 'My visitor code expired early. Could you reset it?', 'resolved', 'normal', 'general', -17],
    ['804', elena, 'Air filter replacement', 'Please add unit 804 to the next filter change.', 'closed', 'low', 'hvac', -38],
    ['405', of('405').id, 'Dryer vent cleaning', 'Please add us to the next vent cleaning visit.', 'closed', 'low', 'general', -26],
  ].map(([n, by, title, description, status, priority, category, d]) => ({ community_id: c.id, unit_id: unit(n), unit_label: n, submitted_by_id: by, title, description, status, priority, category, assigned_to_id: ['in_progress', 'resolved', 'closed'].includes(status) ? c.manager : null, resolution_description: ['resolved', 'closed'].includes(status) ? 'Repaired by the building engineer and checked with the resident.' : null, resolution_date: ['resolved', 'closed'].includes(status) ? at(d + 2) : null, created_at: at(d, d === 0 ? '08:10' : '15:05'), updated_at: at(d, d === 0 ? '08:10' : '16:30') })));
  await ins('maintenance_comments', [[mr[0], c.manager, 'Thanks, Elena. A technician will be there Thursday between 9 and 11 a.m.', -1], [mr[0], elena, 'That works. I will be home all morning.', -1], [mr[2], c.manager, 'Coastline Air & Heat is on the way today before 3 p.m.', 0]].map(([request_id, user_id, text, d], n) => ({ community_id: c.id, request_id, user_id, text, is_internal: false, created_at: at(d, `0${7 + (n % 2)}:3${n}`) })));
  await ins('work_orders', [
    ['Replace slider lock, unit 804', '804', 3, 'high', 'assigned', -1], ['Diagnose AC, unit 502', '502', 4, 'urgent', 'in_progress', -1], ['Quarterly elevator inspection', null, 0, 'medium', 'assigned', -5],
    ['Trace ceiling stain, unit 608', '608', 3, 'high', 'assigned', -2], ['Irrigation controller replacement', null, 1, 'medium', 'in_progress', -6], ['Pool heater annual service', null, 2, 'low', 'created', -1],
    ['Fire extinguisher tags, floors 2 to 10', null, 6, 'medium', 'completed', -15], ['Railing cap, unit 903', '903', 5, 'high', 'closed', -14],
  ].map(([title, n, v, priority, status, d]) => ({ community_id: c.id, title, description: null, unit_id: n ? unit(n) : null, vendor_id: vend[v], assigned_by_user_id: c.manager, priority, status, sla_response_hours: 24, sla_completion_hours: 120, assigned_at: status === 'created' ? null : at(d, '10:00'), started_at: ['in_progress', 'completed', 'closed'].includes(status) ? at(d, '13:00') : null, completed_at: ['completed', 'closed'].includes(status) ? at(d + 2) : null, closed_at: status === 'closed' ? at(d + 3) : null, created_at: at(d, '09:00') })));
  const am = await ins('amenities', [
    ['Bayview Room', 'Waterfront event room with catering kitchen.', 'Lobby level', 60, { minDurationMinutes: 60, maxDurationMinutes: 300, advanceBookingDays: 90 }], ['Rooftop Terrace', 'Open-air terrace with grills and lounge seating.', 'Rooftop', 40, { minDurationMinutes: 60, maxDurationMinutes: 240, advanceBookingDays: 60 }],
    ['Guest Suite', 'One-bedroom suite for visiting family.', 'Floor 2', 4, { advanceBookingDays: 120 }], ['Pickleball Court', 'Lighted court with benches.', 'North lawn', 8, { minDurationMinutes: 60, maxDurationMinutes: 120, advanceBookingDays: 14 }], ['Conference Room', 'Seats eight. Screen and video conferencing.', 'Lobby level', 8, { minDurationMinutes: 30, maxDurationMinutes: 180, advanceBookingDays: 30 }],
  ].map(([name, description, location, capacity, booking_rules]) => ({ community_id: c.id, name, description, location, capacity, booking_rules, is_bookable: true })));
  await ins('amenity_reservations', [[0, elena, '804', 4, '17:00', '21:00', 'Family birthday'], [1, of('503').id, '503', 2, '17:30', '20:30', null], [3, president, '1001', 1, '08:00', '09:30', null], [3, of('304').id, '304', 2, '09:00', '10:30', null], [4, treasurer, '605', 3, '10:00', '12:00', 'Audit prep'], [2, of('606').id, '606', 18, '15:00', '20:00', null], [3, elena, '804', 5, '08:00', '09:00', null]].map(([a, user_id, n, d, s, e, notes]) => ({ community_id: c.id, amenity_id: am[a], user_id, unit_id: unit(n), start_time: at(d, s), end_time: at(d, e), notes, status: 'confirmed' })));

  // ── front desk ──
  await ins('package_log', [['804', 'Elena Vasquez', 'UPS', 'received', 0, null], ['307', 'Jordan Blake', 'Amazon', 'notified', 0, null], ['804', 'Elena Vasquez', 'FedEx', 'notified', -1, null], ['804', 'Elena Vasquez', 'Amazon', 'notified', -2, null], ['307', 'Jordan Blake', 'USPS', 'notified', -1, null], ['605', 'Priya Raman', 'FedEx', 'notified', -1, null], ['1001', 'Marcus Ellery', 'USPS', 'received', 0, 'Signature required'], ['502', of('502').name, 'Amazon', 'notified', -1, null], ['206', of('206').name, 'UPS', 'notified', -2, null], ['804', 'Elena Vasquez', 'USPS', 'picked_up', -4, null], ['901', of('901').name, 'FedEx', 'picked_up', -3, null], ['703', of('703').name, 'Amazon', 'picked_up', -2, null], ['408', of('408').name, 'DHL', 'picked_up', -5, null]].map(([n, recipient_name, carrier, status, d, notes], k) => ({ community_id: c.id, unit_id: unit(n), recipient_name, carrier, tracking_number: `1Z${(4471 + k * 317).toString()}0${k}88`, status, received_by_staff_id: c.manager, picked_up_at: status === 'picked_up' ? at(d + 1, '17:20') : null, picked_up_by_name: status === 'picked_up' ? recipient_name : null, notes, created_at: at(d, d === 0 ? `0${8 + (k % 2)}:1${k}` : '14:1' + (k % 10)), updated_at: at(d, '14:30') })));
  const V = (visitor_name, purpose, n, host, guest_type, o) => ({ community_id: c.id, visitor_name, purpose, host_unit_id: unit(n), host_user_id: host, guest_type, expected_arrival: at(0, '13:00'), checked_in_at: null, checked_out_at: null, pass_code: randomUUID().slice(0, 8).toUpperCase(), valid_from: at(0, '00:01'), valid_until: at(1, '00:01'), vehicle_make: null, vehicle_model: null, vehicle_color: null, vehicle_plate: null, expected_duration_minutes: 180, created_at: at(-1), ...o, ...(o.checked_in_at && !o.checked_out_at ? { expected_arrival: o.checked_in_at, valid_from: o.valid_from ?? at(-1) } : {}) });
  await ins('visitor_log', [
    V('Carla Mendes', 'Housekeeper', '804', elena, 'recurring', { valid_from: at(-90), valid_until: at(120), expected_arrival: at(0, '09:00'), checked_in_at: minutesAgo(70) }),
    V('Ruth Vasquez', 'Family', '804', elena, 'permanent', { valid_from: at(-200), valid_until: at(165), expected_arrival: at(1, '09:00') }),
    V('Sofia Vasquez', 'Family', '804', elena, 'one_time', { expected_arrival: at(0, '15:30'), vehicle_make: 'Honda', vehicle_model: 'CR-V', vehicle_color: 'Blue', vehicle_plate: 'MKV 218' }),
    V('Coastline Air & Heat', 'Contractor', '502', of('502').id, 'vendor', { valid_from: at(-30), valid_until: at(335), expected_arrival: at(0, '10:30'), checked_in_at: minutesAgo(50), vehicle_make: 'Ford', vehicle_model: 'Transit', vehicle_color: 'White', vehicle_plate: 'CAH 04' }),
    V('Nora Haskell', 'Guest', '605', treasurer, 'one_time', { expected_arrival: at(0, '11:00'), checked_in_at: minutesAgo(95) }),
    V('Theo Brandt', 'Guest', '1001', president, 'one_time', { expected_arrival: at(0, '18:00') }),
    V('Maya Blake', 'Family', '307', jordan, 'recurring', { valid_from: at(-60), valid_until: at(120), expected_arrival: at(1, '10:00') }),
    V('Dog walker: Happy Trails', 'Vendor', '703', of('703').id, 'vendor', { valid_from: at(-60), valid_until: at(60), expected_arrival: at(1, '12:00') }),
    V('Paul Everett', 'Realtor', '901', of('901').id, 'one_time', { expected_arrival: at(1, '14:00'), valid_until: at(2, '00:01') }),
    V('Lena Ostrow', 'Guest', '804', elena, 'one_time', { expected_arrival: at(-2, '17:00'), checked_in_at: at(-2, '17:08'), checked_out_at: at(-2, '21:40'), valid_from: at(-2, '00:01'), valid_until: at(-1, '00:01') }),
  ]);

  // ── violations, ARC, storm ──
  await ins('violations', [
    ['403', of('401').id, 'parking', 'Vehicle parked in the guest space for eleven nights; the limit is seven.', 'noticed', 'moderate', -9, { notice_date: dateOnly(-7) }],
    ['708', of('706').id, 'noise', 'Amplified music after 10:00 p.m. on two weeknights.', 'hearing_scheduled', 'moderate', -24, { notice_date: dateOnly(-18), hearing_date: at(dow(17, 2), '18:00'), hearing_location: 'Bayview Room, Lobby Level' }],
    ['905', elena, 'common_area_misuse', 'Beach gear stored in the corridor outside the unit.', 'reported', 'minor', -2, {}],
    ['206', of('208').id, 'pet', 'Dog off leash on the pool deck.', 'resolved', 'minor', -44, { notice_date: dateOnly(-42), resolution_date: at(-33), resolution_notes: 'Owner acknowledged the rule. No further reports.' }],
    ['602', elena, 'trash', 'Bulk items left at the trash chute.', 'resolved', 'minor', -71, { notice_date: dateOnly(-69), resolution_date: at(-62), resolution_notes: 'Items removed the next day.' }],
  ].map(([n, by, category, description, status, severity, d, extra]) => ({ community_id: c.id, unit_id: unit(n), reported_by_user_id: by, category, description, status, severity, notice_date: null, hearing_date: null, hearing_location: null, resolution_date: null, resolution_notes: null, created_at: at(d, '11:15'), ...extra })));
  await ins('arc_submissions', [['804', elena, 'Impact-rated balcony slider', 'Replace the existing bayside slider with an impact-rated unit in matching bronze.', 'Windows or doors', 'under_review', -8, {}], ['1003', of('1003').id, 'Hurricane shutter replacement', 'Replace accordion shutters on the east balcony with the approved profile.', 'Awning or shutters', 'submitted', -3, {}], ['605', treasurer, 'Tile flooring with sound underlayment', 'Porcelain tile in the living area over the approved underlayment.', 'Other', 'approved', -40, { review_notes: 'Approved as submitted. Underlayment meets the specification.', decided_by_user_id: president, decided_at: at(-31) }]].map(([n, by, title, description, project_type, status, d, extra]) => ({ community_id: c.id, unit_id: unit(n), submitted_by_user_id: by, title, description, project_type, status, estimated_start_date: dateOnly(d + 40), estimated_completion_date: dateOnly(d + 70), review_notes: null, decided_by_user_id: null, decided_at: null, created_at: at(d, '10:45'), ...extra })));
  await ins('storm_damage_reports', [['804', elena, 'Unit 804 balcony', 'exterior', 'moderate', 'Screen panel torn and one railing cap loose after the wind event.', 'acknowledged'], ['1001', president, 'Rooftop terrace', 'common_area', 'moderate', 'Two pergola slats displaced and a planter overturned.', 'closed'], ['206', of('206').id, 'Unit 206 master bedroom', 'water', 'minor', 'Water intrusion at the window sill.', 'closed'], ['905', of('905').id, 'North lawn', 'other', 'minor', 'Large palm frond debris across the pickleball court.', 'closed'], ['608', of('608').id, 'Unit 608 guest bath', 'water', 'moderate', 'Ceiling stain that appeared after the storm.', 'submitted']].map(([n, by, location_label, category, severity, description, status], k) => ({ community_id: c.id, unit_id: unit(n), reported_by: by, occurred_at: at(-61, '07:30'), location_label, category, severity, description, status, created_at: at(-60 + k, '09:20') })));

  // ── board ──
  const everyone = [elena, president, treasurer, ...people.map((p) => p.id)];
  const polls = await ins('polls', [['Lobby furniture palette', 'The design committee narrowed the lobby refresh to three palettes. Which do you prefer?', ['Sand and sea glass', 'Driftwood and navy', 'Coral and linen'], 9, true, -5], ['Pool hours during season', 'Should the pool stay open until 9:00 p.m. from December through April?', ['Yes, extend to 9:00 p.m.', 'Keep dawn to dusk'], 4, true, -10], ['Best day for the spring social', null, ['Friday evening', 'Saturday afternoon', 'Sunday brunch'], -40, false, -60]].map(([title, description, options, end, is_active, d]) => ({ community_id: c.id, title, description, poll_type: 'single_choice', options, ends_at: at(end, '17:00'), created_by_user_id: president, is_active, created_at: at(d) })));
  const votes = [];
  const opts = [['Sand and sea glass', 'Driftwood and navy', 'Coral and linen'], ['Yes, extend to 9:00 p.m.', 'Keep dawn to dusk'], ['Friday evening', 'Saturday afternoon', 'Sunday brunch']];
  polls.forEach((poll_id, p) => [c.manager, ...everyone].forEach((user_id, k) => { if (k === 0 || (k === 1 && p === 0) || (k > 1 && (k * 7 + p) % 10 < 7)) { const o = opts[p]; const pick = p === 1 ? (k % 4 === 0 ? 1 : 0) : [0, 0, 1, 0, 2, 1, 0][k % 7]; votes.push({ community_id: c.id, poll_id, user_id, selected_options: [o[pick]], created_at: at([-4, -9, -58][p], '17:00') }); } }));
  await ins('poll_votes', votes);
  const th = await ins('forum_threads', [['Pickleball round robin on Saturdays', 'We have a friendly group that meets at 8:00 a.m. All levels welcome. Paddles available if you need one.', of('304').id, false, -3], ['Recommendations for a balcony tile installer?', 'We are planning our balcony project for the spring and would love names of installers neighbors were happy with.', elena, false, -5], ['Read first: forum guidelines', 'Please keep posts neighborly. Maintenance issues go through Operations so nothing gets missed.', c.manager, true, -200], ['Carpool to the Saturday farmers market', 'Leaving the lobby at 7:45 a.m. Room for three.', of('404').id, false, -8]].map(([title, body, author_user_id, is_pinned, d]) => ({ community_id: c.id, title, body, author_user_id, is_pinned, created_at: at(d, '08:20'), updated_at: at(d, '08:20') })));
  await ins('forum_replies', [[th[0], 'Count me in this week.', elena, -2], [th[0], 'Great group. We will bring the cooler.', of('408').id, -2], [th[0], 'Is there a beginner hour?', of('603').id, -1], [th[1], 'We used the same crew for 605 and 607 and both came out well. I will send you the name.', treasurer, -4], [th[1], 'Remember to file an ARC request first. Approval took about a week for us.', of('608').id, -4], [th[3], 'Saving me a seat?', president, -7]].map(([thread_id, body, author_user_id, d], k) => ({ community_id: c.id, thread_id, body, author_user_id, created_at: at(d, `0${8 + (k % 2)}:4${k}`) })));

  // ── emergency alerts ──
  const bc = await ins('emergency_broadcasts', [['Boil water notice lifted', 'The county has lifted the precautionary boil water notice for our area. Please run each tap for one minute before use.', 'info', 'all', -19], ['Tropical storm watch: secure balconies', 'A tropical storm watch is in effect. Remove all items from balconies by 6:00 p.m. and review the hurricane guide in Documents. The garage gate will be held open overnight.', 'emergency', 'all', -62], ['Water shutoff tonight, floors 2 to 6', 'Emergency valve repair from 9:00 p.m. to midnight. Please store water for overnight use.', 'urgent', 'all', -131]].map(([title, body, severity, target_audience, d]) => ({ community_id: c.id, title, body, severity, target_audience, channels: 'email', recipient_count: 78, sent_count: 78, delivered_count: 78, failed_count: 0, initiated_by: c.manager, initiated_at: at(d, '14:00'), completed_at: at(d, '14:02'), created_at: at(d, '14:00') })));
  const all = await sql`select ur.user_id, u.email, u.phone from user_roles ur join users u on u.id = ur.user_id where ur.community_id = ${c.id}`;
  for (const [k, b] of bc.entries()) {
    const d = [-19, -62, -131][k];
    await ins('emergency_broadcast_recipients', all.map((r) => ({ community_id: c.id, broadcast_id: b, user_id: r.user_id, email: r.email, phone: r.phone, sms_status: 'skipped', email_status: 'sent', email_sent_at: at(d, '14:01') })));
    await sql`update emergency_broadcasts set recipient_count = ${all.length}, sent_count = ${all.length}, delivered_count = ${all.length} where id = ${b}`;
  }

  // ── e-sign ──
  const F = (id, type, signerRole, x, y, w, h, label) => ({ id, type, signerRole, page: 0, x, y, width: w, height: h, required: true, label });
  const forms = [
    ['Annual Meeting Proxy', 'proxy', 'Names a proxy holder to vote at the annual members\' meeting.', { version: 1, signerRoles: ['owner', 'proxy_holder'], fields: [F('name', 'text', 'owner', 12, 42, 36, 4, 'Owner name'), F('unit', 'text', 'owner', 54, 42, 18, 4, 'Unit'), F('sig', 'signature', 'owner', 12, 66, 36, 7, 'Owner signature'), F('date', 'date', 'owner', 54, 68, 20, 4, 'Date signed'), F('psig', 'signature', 'proxy_holder', 12, 78, 36, 7, 'Proxy holder signature')] }],
    ['Lease Application Approval', 'custom', 'Board approval of a lease, signed by the owner and the Association.', { version: 1, signerRoles: ['owner', 'association'], fields: [F('name', 'text', 'owner', 12, 42, 36, 4, 'Owner name'), F('sig', 'signature', 'owner', 12, 66, 36, 7, 'Owner signature'), F('asig', 'signature', 'association', 12, 78, 36, 7, 'Association signature')] }],
    ['Moving and Elevator Agreement', 'custom', 'Reserves the service elevator and sets the move-in rules.', { version: 1, signerRoles: ['resident'], fields: [F('name', 'text', 'resident', 12, 42, 36, 4, 'Resident name'), F('day', 'date_entry', 'resident', 54, 42, 20, 4, 'Move date'), F('sig', 'signature', 'resident', 12, 66, 36, 7, 'Signature'), F('date', 'date', 'resident', 54, 68, 20, 4, 'Date signed')] }],
  ];
  const tpl = [];
  for (const [name, template_type, description, schema] of forms) {
    const path = `communities/${c.id}/esign-templates/showcase-${name.toLowerCase().replace(/[^a-z]+/g, '-')}.pdf`;
    await upload(path, await makePdf(c, name, [['Agreement', description], ['Terms', 'The signer has read this form and agrees to its terms. The Association keeps a signed copy with its official records.']]));
    const [id] = await ins('esign_templates', { community_id: c.id, external_id: randomUUID(), name, description, source_document_path: path, template_type, fields_schema: schema, status: 'active', created_by: c.manager, created_at: at(-150) });
    tpl.push({ id, path, schema, name });
  }
  const S = async (t, subject, status, d, signers, expires = 25) => {
    const [id] = await ins('esign_submissions', { community_id: c.id, template_id: tpl[t].id, external_id: randomUUID(), status, fields_schema: tpl[t].schema, source_document_path: tpl[t].path, send_email: false, signing_order: 'sequential', message_subject: subject, message_body: 'Please review and sign.', expires_at: at(expires), completed_at: status === 'completed' ? at(d + 2) : null, created_by: c.manager, created_at: at(d, '10:00') });
    const sIds = await ins('esign_signers', signers.map(([uid, name, role, st], k) => ({ community_id: c.id, submission_id: id, external_id: randomUUID(), user_id: uid, email: `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`, name, role, slug: randomUUID(), sort_order: k, status: st, opened_at: st === 'pending' ? null : at(d + 1), completed_at: st === 'completed' ? at(d + 1, '16:20') : null })));
    await ins('esign_events', [{ community_id: c.id, submission_id: id, event_type: 'created', event_data: {}, created_at: at(d, '10:00') }]);
    for (const [k, s] of signers.entries()) if (s[3] === 'completed') await ins('esign_events', { community_id: c.id, submission_id: id, signer_id: sIds[k], event_type: 'signer_completed', event_data: {}, created_at: at(d + 1, '16:20') });
    return id;
  };
  await S(0, `Proxy for the ${YEAR + 1} annual meeting`, 'pending', -1, [[elena, 'Elena Vasquez', 'owner', 'pending'], [president, 'Marcus Ellery', 'proxy_holder', 'pending']], 40);
  await S(0, `Proxy, unit 605`, 'pending', -3, [[treasurer, 'Priya Raman', 'owner', 'completed'], [president, 'Marcus Ellery', 'proxy_holder', 'opened']], 38);
  await S(1, 'Lease approval, unit 307', 'pending', -4, [[investor.id, investor.name, 'owner', 'completed'], [c.manager, 'Dana Whitfield', 'association', 'opened']], 10);
  await S(2, 'Move-in, unit 703', 'completed', -20, [[of('703').id, of('703').name, 'resident', 'completed']], 5);
  await S(2, 'Move-in, unit 408', 'completed', -33, [[of('408').id, of('408').name, 'resident', 'completed']], -3);

  // ── the rest ──
  await ins('faqs', [['How do I reserve the Bayview Room?', 'Open Operations, choose Amenities and pick an open time. Reservations open 90 days ahead.'], ['When are maintenance fees due?', `Fees are due on day ${dueDates(1, 9).dueDay} of each month.`], ['Where do I find the budget and minutes?', 'Every official record is in Documents, filed by category.'], ['How do I report a repair?', 'Open Operations and submit a request. You can follow its progress there.']].map(([question, answer], n) => ({ community_id: c.id, question, answer, sort_order: n })));
  const note = (user_id, category, title, body, d, read, url) => ({ community_id: c.id, user_id, category, title, body, action_url: url, source_type: category, source_id: randomUUID(), priority: 'normal', read_at: read ? at(d, '18:00') : null, created_at: at(d, d === 0 ? '09:05' : '10:20') });
  for (const u of [c.manager, president, treasurer, elena, jordan]) await ins('notifications', [
    note(u, 'announcement', 'Exterior painting begins in January', 'The Board received three bids and will vote on the award.', -1, false, `/announcements/${annIds[0]}?communityId=${c.id}`),
    note(u, 'meeting', `Notice: ${YEAR + 1} Budget Meeting`, `${longDate(dow(15, 4))} at 6:30 p.m., Bayview Room`, -2, false, `/communities/${c.id}/meetings`),
    note(u, 'document', `Proposed Annual Budget ${YEAR + 1} posted`, 'Filed under Financial Records.', -2, u === c.manager, `/communities/${c.id}/documents`),
    note(u, 'maintenance', 'Elevator two returns to service', 'Elevator two passed its state inspection.', -6, true, `/announcements/${annIds[2]}?communityId=${c.id}`),
    note(u, 'announcement', 'Holiday lighting and lobby gathering', null, -8, true, `/announcements/${annIds[3]}?communityId=${c.id}`),
  ]);
  for (const [id, d] of [[noticeDoc, -2], [bids, -24], [contractsList, -58], [permit, -70], [sirs, -96], [milestone, -120], [stmt.id, stmt.posted], [budget, -316]]) audit.push({ action: 'create', resource_type: 'document', resource_id: String(id), created_at: at(d, '10:20') });
  audit.push({ action: 'update', resource_type: 'maintenance_request', resource_id: String(mr[0]), old_values: { status: 'acknowledged' }, new_values: { status: 'in_progress' }, created_at: at(-1, '09:10') });
  audit.push({ action: 'create', resource_type: 'assessment', resource_id: String(specialId), new_values: { title: 'Seawall Cap Repair' }, created_at: at(-123) });
  await writeAudit(c, audit);
  await website(c, [
    ['hero', { photos: [{ alt: 'Old dock pilings in the bay at sunset, sailboats on the horizon', stock: 'pilings-dusk' }], headline: 'Welcome to {{name}}', subtitle: '{{units}} homes on Sarasota Bay. Meeting notices, news and community records, all in one place.' }],
    ['quicklinks', {}],
    ['text', { heading: 'Life on the bay', body: 'Marlowe Key is a nine-floor waterfront condominium in Sarasota. Owners and residents share a bayside pool, a rooftop terrace and a short walk to the marina.' }],
    ['announcements', { limit: 3 }],
    ['meetings', { limit: 5 }],
    ['amenities', { heading: 'Amenities', items: [{ name: 'Bayview Room', description: 'Waterfront event room with a catering kitchen.' }, { name: 'Rooftop Terrace', description: 'Grills, lounge seating and the sunset.' }, { name: 'Pool and deck', description: 'Open dawn to dusk, steps from the seawall.' }, { name: 'Guest Suite', description: 'A one-bedroom suite for visiting family.' }, { name: 'Pickleball Court', description: 'Lighted, on the north lawn.' }, { name: 'Conference Room', description: 'Seats eight, with video conferencing.' }] }],
    ['documents', { limit: 5, includeCategories: ['budget', 'minutes', 'financial', 'rules', 'other'] }],
    ['board', { heading: 'Board of Directors' }],
    ['faq', { heading: 'Common questions', items: [{ question: 'How do I get access to owner records?', answer: 'Select Resident Login and sign in with the email address the office has on file.' }, { question: 'When does the Board meet?', answer: 'The second Wednesday of the month at 6:30 p.m. in the Bayview Room.' }, { question: 'How do I reach the office?', answer: 'Call (941) 555-0142, Monday to Friday, 9:00 a.m. to 4:30 p.m.' }] }],
    ['contact', { showBoard: true, showManagement: true }],
  ]);
  await setOnboardingDone(c);
  return c;
}
