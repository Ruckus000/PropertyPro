// Shared helpers for the promotional-screenshot showcase data. Local sandbox only.
import postgres from 'postgres';
import { createRequire } from 'node:module';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { isLoopback } from './loopback.mts';

// supabase-js is packages/db's dependency, not the root's.
const { createClient } = createRequire(new URL('../../packages/db/package.json', import.meta.url))('@supabase/supabase-js');

// Checked when the module loads, before any client exists.
if (
  process.env.PROPERTYPRO_AGENT_SANDBOX !== '1' ||
  !isLoopback(process.env.DATABASE_URL, ['postgres:', 'postgresql:']) ||
  !isLoopback(process.env.NEXT_PUBLIC_SUPABASE_URL, ['http:'])
) {
  throw new Error('Refusing: run through scripts/agent-env.sh exec, against a loopback sandbox.');
}

export const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
const storage = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
}).storage.from('documents');

const isJson = (v) => v !== null && typeof v === 'object' && !(v instanceof Date);

/** Insert rows, return ids in order. Objects and arrays go in as jsonb. */
export async function ins(table, rows) {
  // Lists in the app are ordered by id, so insert the oldest first.
  const given = Array.isArray(rows) ? rows : [rows];
  const order = given.map((_, i) => i);
  if (given.every((r) => r.created_at instanceof Date)) order.sort((a, b) => given[a].created_at - given[b].created_at || a - b);
  const sorted = await insertInOrder(table, order.map((i) => given[i]));
  const ids = [];
  order.forEach((i, k) => { ids[i] = sorted[k]; });
  return ids;
}
// "Today at 8:10" has not happened yet when this runs at 7:00.
const PAST = new Set(['created_at', 'updated_at', 'posted_at', 'published_at', 'read_at', 'paid_at']);
async function insertInOrder(table, list) {
  const ids = [];
  const keyOf = (r) => Object.keys(r).join();
  for (let i = 0; i < list.length; ) {
    let j = i + 1;
    while (j < list.length && j - i < 400 && keyOf(list[j]) === keyOf(list[i])) j += 1;
    const batch = list.slice(i, j).map((r) =>
      Object.fromEntries(Object.entries(r).map(([k, v]) => [k, PAST.has(k) && v > NOW ? new Date(NOW) : isJson(v) ? sql.json(v) : v])),
    );
    const out = await sql`insert into ${sql(table)} ${sql(batch)} returning id`;
    ids.push(...out.map((r) => (typeof r.id === 'string' && /^\d+$/.test(r.id) ? Number(r.id) : r.id)));
    i = j;
  }
  return ids;
}

// ── time ────────────────────────────────────────────────────────────────────
const TZ = 'America/New_York';
// Read once, so a run that crosses midnight still agrees with itself.
const NOW = Date.now();
const [Y, M, D] = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(NOW)).split('-').map(Number);
export const YEAR = Y;
// Calendar days, held as noon UTC: adding 86,400,000 ms to a clock time drifts a day across a DST change.
const day = (offset) => new Date(Date.UTC(Y, M - 1, D + offset, 12));
const offsetOf = (date) => Math.round((date - day(0)) / 864e5);
const name = (offset, options) => day(offset).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });
export const dateOnly = (offset) => day(offset).toISOString().slice(0, 10);
export const monthYear = (offset) => name(offset, { month: 'long', year: 'numeric' });
export const longDate = (offset) => name(offset, { month: 'long', day: 'numeric', year: 'numeric' });
/** The instant `offset` days from today at HH:MM Eastern. */
export function at(offset, hm = '12:00') {
  const naive = new Date(`${dateOnly(offset)}T${hm}:00Z`);
  const eastern = new Date(naive.toLocaleString('en-US', { timeZone: TZ }));
  const utc = new Date(naive.toLocaleString('en-US', { timeZone: 'UTC' }));
  return new Date(naive.getTime() + (utc - eastern));
}
export const minutesAgo = (n) => new Date(NOW - n * 6e4);
/** First offset >= min that falls on weekday `want` (0 = Sunday). */
export function dow(min, want) {
  let n = min;
  while (day(n).getUTCDay() !== want) n += 1;
  return n;
}
/** Offset of a day of the month, `months` from this one. */
export const monthDay = (months, dayOfMonth) => offsetOf(new Date(Date.UTC(Y, M - 1 + months, dayOfMonth, 12)));
/** Offset of the second `want` weekday of the month `months` from this one. */
export const secondDow = (months, want) => dow(monthDay(months, 8), want);
export const today = D;

// ── documents ───────────────────────────────────────────────────────────────
const FILLER = [
  'This record is maintained by the Association as part of its official records and is available to unit owners through the owner portal.',
  'The Board of Directors reviewed this document at a duly noticed meeting at which a quorum was present.',
  'Questions about this record may be directed to the management office during posted office hours.',
  'Nothing in this document modifies the Declaration, the Bylaws or applicable Florida law.',
];
export async function makePdf(community, title, sections, subtitle) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  const serif = await doc.embedFont(StandardFonts.TimesRomanBold);
  const body = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.12, 0.16, 0.2);
  const soft = rgb(0.4, 0.44, 0.48);
  const page = doc.addPage([612, 792]);
  const color = community.pdfColor;
  page.drawRectangle({ x: 0, y: 780, width: 612, height: 12, color });
  page.drawText(community.legalName, { x: 56, y: 736, size: 12, font: bold, color });
  page.drawText(`${community.address1}, ${community.city}, Florida ${community.zip}`, { x: 56, y: 720, size: 9, font: body, color: soft });
  page.drawLine({ start: { x: 56, y: 708 }, end: { x: 556, y: 708 }, thickness: 0.75, color: rgb(0.8, 0.8, 0.8) });
  const wrap = (text, font, size, width) => {
    const lines = [];
    let line = '';
    for (const word of text.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width) { lines.push(line); line = word; } else line = next;
    }
    lines.push(line);
    return lines;
  };
  let y = 676;
  for (const l of wrap(title, serif, 21, 500)) { page.drawText(l, { x: 56, y, size: 21, font: serif, color: ink }); y -= 26; }
  if (subtitle) { page.drawText(subtitle, { x: 56, y, size: 10, font: body, color: soft }); y -= 24; }
  const blocks = sections ?? [
    ['Purpose', FILLER[0]], ['Adoption', FILLER[1]], ['Scope', FILLER[3]], ['Contact', FILLER[2]],
  ];
  let n = 0;
  for (const [head, text] of blocks) {
    n += 1; y -= 8;
    if (y < 90) break;
    page.drawText(`${n}.  ${head}`, { x: 56, y, size: 11.5, font: bold, color: ink }); y -= 17;
    for (const para of Array.isArray(text) ? text : [text]) {
      for (const l of wrap(para, body, 10.5, 484)) {
        if (y < 80) break;
        page.drawText(l, { x: 72, y, size: 10.5, font: body, color: ink }); y -= 15;
      }
    }
    y -= 6;
  }
  page.drawText('Sample record created for product demonstration', { x: 56, y: 40, size: 8, font: body, color: soft });
  return doc.save();
}
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export async function upload(path, bytes) {
  const { error } = await storage.upload(path, bytes, { contentType: 'application/pdf', upsert: true });
  if (error) throw new Error(`upload ${path}: ${error.message}`);
}
export async function addDoc(c, { title, category, posted = -60, sections, subtitle, by, source = 'library', publicAccess = false, description = null }) {
  const bytes = await makePdf(c, title, sections, subtitle);
  const path = `communities/${c.id}/documents/showcase/${slugify(title)}.pdf`;
  await upload(path, bytes);
  const when = posted instanceof Date ? posted : at(posted, '10:20');
  const [id] = await ins('documents', {
    community_id: c.id, category_id: category ? c.cat[category] : null, title, description,
    file_path: path, file_name: `${slugify(title)}.pdf`, file_size: bytes.length + 184_000, mime_type: 'application/pdf',
    source_type: source, uploaded_by: by ?? c.manager, extraction_status: 'completed', public_access: publicAccess,
    search_text: `${title} ${(sections ?? []).flat(2).join(' ')}`,
    posted_at: when, created_at: when, updated_at: when, extracted_at: when,
  });
  return id;
}

// ── people ──────────────────────────────────────────────────────────────────
const FIRST = 'Amelia Rafael Nadia Colin Beatriz Warren Simone Hector Joyce Damian Leila Grant Yolanda Pierce Camille Oscar Ingrid Terrell Maribel Stuart Anjali Felix Denise Mateo Carolyn Idris Paulette Vincent Noemi Garrett Sylvia Kenji Rosalind Abel Tamara Dominic Estelle Julian Monique Arthur Lucia Wendell Fatima Russell Ivonne Clark Delphine Samuel Gloria Nolan Pilar Edwin Vera Malcolm Celeste Ruben Harriet Omar Judith Leon'.split(' ');
const LAST = 'Prentiss Aguilar Donnelly Feldman Marchetti Osei Whitcomb Delgado Kowalski Baptiste Sandoval Hargrove Nakamura Pruitt Ferreira Lindgren Abernathy Castro Mulvaney Sharma Beaumont Rourke Villanueva Tran Holloway Petrakis Simmons Duarte Eastman Goldberg Morales Vance Ibarra Cranston Nguyen Salazar Thornbury Rossi Kessler Fontaine Ocampo Barlow Hadley Mercado Stavros Wexler Quintero Lambert Rhodes Chaudhry Espinal Galloway Trujillo Norwood Adeyemi Calloway Reyes Sorensen Bautista Merritt Huang Delacroix Pratt Solis Whitaker Zamora'.split(' ');
export const person = (i) => `${FIRST[(i * 7) % FIRST.length]} ${LAST[(i * 13) % LAST.length]}`;
export const emailFor = (name, key) => `${slugify(name).replace(/-/g, '.')}.${key}@example.com`;

export async function addResident(c, i, { owner }) {
  const name = person(i);
  const email = emailFor(name, c.key);
  const [{ id }] = await sql`
    insert into users (id, email, full_name, phone, terms_accepted_at, created_at)
    values (gen_random_uuid(), ${email}, ${name}, ${`+1${c.areaCode}5550${100 + (i % 100)}`}, now() - interval '300 days', now() - interval '300 days')
    returning id`;
  await sql`insert into user_roles (user_id, community_id, role, is_unit_owner, display_title, created_at)
    values (${id}, ${c.id}, 'resident', ${owner}, ${owner ? 'Owner' : 'Tenant'}, now() - interval '300 days')`;
  // The directory reads portal use from auth.users. About four in five have signed in.
  const seen = i % 5 !== 2;
  await sql`insert into auth.users (id, instance_id, aud, role, email, is_sso_user, is_anonymous, created_at, updated_at, last_sign_in_at,
      confirmation_token, recovery_token, email_change, email_change_token_new)
    values (${id}, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', ${`${id}@agent.local`}, false, false, now(), now(), ${seen ? at(-(i % 19), '12:00') : null},
      '', '', '', '')`; // GoTrue cannot list users at all while any of these four is NULL
  return { id, name, email };
}

/** Looks a resident up by the home they own, so a row's person and unit cannot disagree. */
export const residentsByUnit = (people) => (unit) => {
  const found = people.find((p) => p.unit.number === unit);
  if (!found) throw new Error(`No seeded resident owns ${unit}.`);
  return found;
};

/** A persona created by `pnpm agent:fixture:*`. The address people see is @example.com; the login stays @agent.local. */
export async function persona(c, login, { title, name, phone }) {
  const [row] = await sql`select id from auth.users where email = ${`${login}@agent.local`}`;
  if (!row) throw new Error(`Missing fixture ${login}@agent.local; create it with pnpm agent:fixture:user first.`);
  await sql`update users set email = ${`${login}@example.com`}, phone = ${phone}, full_name = ${name}, terms_accepted_at = now() - interval '300 days' where id = ${row.id}`;
  await sql`update user_roles set display_title = ${title}, created_at = now() - interval '330 days' where user_id = ${row.id} and community_id = ${c.id}`;
  return row.id;
}
