# E-Sign starter templates: what to ship, and how

Date: 2026-12-05. Read at `3f6f92ee4` (main, slices 1 to 9 of the E-Sign program merged).
Method: the same as the [2026-11-30 study](2026-11-30-esign-talmudic-study.md). Nothing in the product was
changed. This study ends in a design, rendered samples and a build plan, and waits for the owner.

None of this is legal advice. Every legal point below is a question for the association's attorney.

> **Changed 2026-12-08 (owner decision).** Verdict 4 no longer holds. There is no attorney gate: every
> community of the kinds a form is written for sees it, and before each send the manager agrees, in a
> pop-up, that the association uses the form at its own risk and PropertyPro is not liable for it
> (`apps/web/src/lib/esign/starters/terms.ts`). The request records the version agreed to. The draft
> footer and the reserved notice space are gone, which changed every wording fingerprint.

## Verdict

1. **Ship five forms**, each one page, each built from one definition so the printed lines and the fields
   cannot drift: **Rules receipt, Pet registration, Vehicle registration, Keys, fobs and remotes receipt**
   (all community types, words varied by type), and a **Move-in or move-out condition report**
   (apartments only, pending teiku 3).
2. **Keep out:** a proxy (teiku 1), an architectural (ARC) request, a violation receipt, any
   assistance-animal form, lease addenda, liability waivers, and a consent to electronic notice.
3. **The server makes each form for each request.** The association's name and address, the resident's
   name, the unit and the manager's details are printed on the page, not typed by the resident. The
   browser never supplies the PDF or the field layout for a starter form.
4. **Nothing reaches a real association until an attorney approves the exact words.** Each form's words
   have a fingerprint; a change to any word changes it, and an approval covers one fingerprint only.
5. **No migration.** Both demo seeds are deleted and the demo uses the same forms.

## The two demo seeds today

Verified: `ESIGN_SEED_TEMPLATES` (`scripts/seed-demo.ts:1592`) holds "Proxy Designation Form" and "Violation
Acknowledgment". Their PDF (`uploadSeedEsignSourceDocument`, `:1471`) is a page listing field names and role
ids in 10 pt; the hand-typed percents (`x: 10, y: 25, ...`) land on that list. Both are seeded into all three
demo communities, the apartment included. The proxy makes the proxy holder a required second signer and the
owner types her own name, unit and the meeting date. The violation form has the owner tick "I agree to take
corrective action by the deadline" and type the deadline herself. Real communities get no templates.

Two points in the brief were stale: the flattener already embeds DejaVu Sans (slice 2), so the WinAnsi trap
applies only to new code that uses the standard fonts; and `pdf-lib` 1.17.1 does have `setLanguage`.

## Standards (fixed before any reader started)

| # | Standard | Pass line |
|---|---|---|
| S1 | Fields land on what is printed | Each field's rectangle equals a drawn rule or box read back from the finished PDF |
| S2 | One source | No hand-typed coordinates; one function makes the PDF and the field list |
| S3 | No legal claims | No "complies with", "valid under", "binding"; every form listed for attorney review |
| S4 | A form managers really send | Two independent sources per form |
| S5 | Small set, short forms | 4 to 6 forms, one Letter page each |
| S6 | Legible on paper | Margins at least 0.5 in, body at least 10 pt, captions at least 8 pt, black on white |
| S7 | Signable on a phone | Minimum field sizes; at most 8 fields per signer |
| S8 | Plain words | Grade 8 or lower, no sentence over 25 words, no em dashes, "Canceled" |
| S9 | Accessible | Unique spoken label per signer field; real text; reading order; gaps named |
| S10 | Tailorable without breaking | Any allowed edit keeps S1 true; unsafe edits not offered |
| S11 | The app fills what it knows | No field asks for something the app holds at send time |
| S12 | Every community, no fuss | New and existing communities, no operator step, no migration if avoidable |
| S13 | Findable when filed | Filed title names form, signer or unit, and date; grouped by category |
| S14 | Right for the community type | No condo words shown to an HOA or apartment, and the reverse |
| S15 | Works with the engine as it is | Existing field types and send checks; certificate still appends |
| S16 | Promises only what happens | Every promise traceable to code or worded as the association's own |
| S17 | The demo stops lying | The demo shows what real communities get |

## Seats

Ten blind readers, each limited to one angle, each citing a standard, a source and what would prove them
wrong. Sonnet for nine; the top model for the legal seat, the prosecutor and the rulings.

| Seat | Angle | Difficulties (P0/P1/P2/P3) |
|---|---|---|
| COUNSEL | Florida association counsel lens (flags only) | 16 (4/9/3/0) |
| MANAGER | A CAM running a condo, an HOA and an apartment | 9 (0/7/1/1) |
| RESIDENT | A 74-year-old owner on an iPhone SE | 11 (0/8/2/1) |
| TYPESETTER | Printed form design | 9 (1/3/3/2) |
| ENGINE | E-Sign engine, one source of truth | 10 (1/5/3/1) |
| BENCH | Competitors, public sources only | 5 (0/3/2/0) |
| PLAIN | Plain language | 8 (0/6/1/1) |
| A11Y | WCAG 2.2, PDF/UA | 10 (1/4/3/2) |
| PONYTAIL | The smallest thing that works | 9 (0/5/3/1) |
| RECORDS | Types, filing, retention | 7 (0/4/2/1) |

Then a **defender** answered all 94 from the code (69 conceded, 23 narrowed, 2 contested) and found 9
factual errors in the seats. Three **dispute advocates** argued five disputes. The **prosecutor** attacked
the defender, the disputes and the judge's own draft, and found **26 new difficulties** (12 P1) and 9 bad
answers. Every seat report, answer and dispute is kept in the shared notes folder
(`templates-study/`), with the prototype.

**Recall.** Before any reader started, the judge sealed 5 defects found while planning: the filed title names
no one (K1), there is no prefill (K2), the proxy holder must sign (K3), the type labels are abbreviations
(K4), and the violation form's "I agree" box (K5). The seats found all five in full (K1 RECORDS-1 and
MANAGER-4, K2 ENGINE-3, K3 COUNSEL-6, K4 PLAIN-1, K5 four seats).

## What the study found

Grouped; each line names the difficulties behind it.

1. **The seeds cannot be fixed, only replaced.** Placeholder page, hand-typed coordinates, fields on top of
   a list of field names, role ids shown to signers, a condo proxy in an apartment.
   (ENGINE-1, TYPESETTER-1, RESIDENT-8, PLAIN-6, PLAIN-7, COUNSEL-16, MANAGER-7, BENCH-1)
2. **A proxy is not a fixed form.** A limited proxy's questions belong to one meeting (the Division's sample,
   Form CO 6000-7, says so); the posted §718.112(2)(b)2 bars proxies in condo board elections (with an
   exception an attorney must read); e-voting has a blocking attorney gate in this repo; Elections already
   keeps `election_proxies`, which an e-signed proxy would never create; there is no "pick exactly one"
   field; §720.306(8)(a) lists date, time and place. (COUNSEL-1 to 9, D2)
3. **"I agree to take corrective action" may read as an admission or a waiver** of the hearing in
   §718.303(3) and §720.305(2). (COUNSEL-10, PLAIN-3, MANAGER-8, RESIDENT-7)
4. **The app holds what the forms ask for.** No prefill exists: `esign_signers.prefilled_fields` is written
   and never read (`submissions.ts:205`). (ENGINE-3, MANAGER-1, BENCH-2, RECORDS-3, RESIDENT-5)
5. **A phone shows a Letter page at half size, and grows every field to 24 px** (`pdf-viewer.tsx:206`,
   `signing-field.tsx` `min-h-6`): about 48 pt of paper. A small box grows over the words below it. Pinch
   zoom is not blocked, but the canvas is drawn once, so zoom enlarges a bitmap. (RESIDENT-1, 2, 10;
   ENGINE-5; D5; prosecutor's attack on RESIDENT-1)
6. **The flattener shrinks typed text to 6 pt before it wraps** (`layoutText`), so narrow or long answers
   print unreadably. (TYPESETTER-3, ENGINE-6, PROS-8)
7. **A screen reader hears field names and none of the form's words.** The viewer is a bare canvas.
   (A11Y-1, 5; PROS-14)
8. **The filed copy cannot be found or grouped**, and a posted "receipt for the rules" can match the
   statutory Rules checklist record, whose matcher does not veto "receipt" (`record-matching.ts:167, 202`).
   (RECORDS-1, 2, 5; MANAGER-4; PROS-6)
9. **The browser would hold a starter's integrity** if it supplied the PDF and fields through the one-off
   send branch, which checks nothing about where they came from. "Send Again" would mail one resident's
   printed form to another. (PROS-2, 3; attack on ENGINE-10)
10. **Production traps:** the font is traced only to the sign and finalize routes, so a new route that
    renders would fail only on Vercel (PROS-5); `guard:contracts` is closed, so no binary preview route
    (PROS-18); `requireEsignReadPermission` admits residents, so it is the wrong gate (PROS-18).

## Disputes and minority opinions

**D1. How a form reaches a send.** PONYTAIL: render once per community, store a template row, change
nothing in the builder. ENGINE: render per request, values printed in. *Ruling:* per request, **made by the
server inside the send** (a `starter` branch), not by the browser. PONYTAIL could not answer that a stored
row cannot print the unit, the resident's name or the walk-through date (S11). ENGINE's first form (browser
renders, then sends through the `document` branch) could not answer the prosecutor: the server would then
trust a client-supplied PDF, layout and version (PROS-2). *Minority (PONYTAIL):* rows are fewer files and
reuse the builder; revisit if per-request rendering proves slow or costly (`ponytail:` marker below).

**D2. Proxy in the set?** MANAGER, PONYTAIL and PLAIN for (the most pressured send, 30 to 80 at once);
COUNSEL against. *Ruling:* not in this set; **teiku 1**. *Minority (MANAGER):* a quorum-only proxy, hidden
until an attorney approves, would still save the most time.

**D3. ARC request in the set?** BENCH for (the most common public form, 9+ sources). COUNSEL and MANAGER
against. *Ruling:* out. The ARC module already takes attachments (`attachmentDocumentIds`) and refuses a
denial without a written reason (`arc/[id]/decide/contract.ts:93-100`); E-Sign has no file field. A second
ARC path would skip both. *Minority (BENCH):* the market expects it; link the ARC module from E-Sign instead.

**D4. Violation notice receipt?** *Ruling:* out until an attorney writes it; no public source, and nothing
in the violations module records receipt today. *Minority (PLAIN):* a receipt-only line is safe enough.

**D5. Phone or paper sizes?** *Ruling:* both, reconciled. 12 pt body, captions above each line, 24 pt
slots with clear space below so a field grown to the phone floor covers only paper, one typed answer per
row, a checkbox field equal to its printed 24 pt square (a whole-row field would put the tick on the
sentence), signature 300 x 48 pt. *Minority (RESIDENT):* design for the phone first, 16 pt key facts.
*Minority (TYPESETTER):* tighter paper layouts are fine because people zoom; not upheld, because zoom
magnifies a bitmap (prosecutor).

## Rulings

120 difficulties (94 from seats, 26 from the prosecutor). **Upheld 92, narrowed 21, rejected 5, teiku 2**
(plus teiku 1 and 3 from the disputes). Duplicates are ruled together. "Fixed in design" means the samples
already meet it; "build" means a slice below.

**Rejected (5):**
- BENCH-4: one page is shorter than the market. S5 asks for it on purpose; long packets bundle asks.
- PONYTAIL-3: "rendering per request is not viable". It is: one object per send, as an upload is today.
- PONYTAIL-4, 7, 9: they describe starter rows (editable rows, a first-use race, stale rows). There are none.

**Narrowed (21):** COUNSEL-2 (an exception in (2)(d) exists; an attorney reads it), COUNSEL-4 (no reserve
question, so avoided), COUNSEL-9 (two signers in one role are now refused; "all owners" still unsolved),
MANAGER-1 (no picker or bulk send: a follow-up, not this set), MANAGER-2 (the starter flow shows no role),
RESIDENT-1 (12 pt adopted; zoom quality needs a device), RESIDENT-8 (the list ends near 39%, not 51%),
RESIDENT-9 and A11Y-9 (signing-page wording, a follow-up), RESIDENT-11 (a progress counter exists),
TYPESETTER-8 (no bold needed), ENGINE-5 (scale is 0.505, not 0.56), ENGINE-10 (the branch exists but proves
nothing about a starter), PLAIN-5 (labels are unique per signer; captions now say what to write), A11Y-1
(interim text alternative in the request's message; a real text layer is a follow-up), A11Y-7 (`setLanguage`
exists), PONYTAIL-2 (true of the builder; the starter flow does not use it), PROS-15 (a typo in a printed
name: the resident can decline; a resident picker is the follow-up), PROS-23 (neutral form code, no vendor
name; attorney flag), PROS-25 (field floor raised to 50 pt for 360 px phones, not 56), PROS-26 (cache the
font bytes; rate-limit the preview).

**Teiku (owner):** PROS-19 (what the demo shows before approval), PROS-20 (Spanish), with D2 and PROS-22.

**Upheld (92):** everything else. The ones that changed the design: COUNSEL-10 to 16, MANAGER-3 to 9,
RESIDENT-2 to 7 and 10, TYPESETTER-2 to 7 and 9, ENGINE-2 to 9, A11Y-2 to 6 and 8, RECORDS-1 to 7, PLAIN-1 to
4 and 6 to 8, and PROS-1 to 14, 16 to 18, 21, 22 and 24.

**Attacks on the defender (9), all upheld:** RECORDS-5 should be conceded (the matcher really does match);
RECORDS-7 holds for type; "zoom is crisp" is unsupported; ENGINE-10 too generous; PONYTAIL-3's folder rule
(`storage-validators.ts:26-31`: each writer owns its own folder); D1's "no contract change" is impossible;
the date field still needs a tap; TYPESETTER-9 covers every printed value, not just the name; the judge's
draft broke D5's own "one typed answer per row" rule.

**The judge's own errors, found by the prosecutor and fixed:** the first prototype's S1 test compared the
field list with itself and could not fail; the footer sat inside the bottom margin and ran past the right
one; two answers shared a row; a "(filled in for you)" caption was untrue; the pet form stated what the
association may require of an assistance animal; a free "note" let a manager print a policy inside an
attorney-approved frame.

## Teiku: questions only the owner can answer

1. **Proxy.** Recommended: no proxy in this set; build it later inside Elections, per meeting, after the
   e-voting attorney gate. Alternative: build a quorum-only proxy now, hidden until an attorney approves.
2. **The demo before approval.** Recommended: the demo shows the five forms with "Draft: wording not yet
   reviewed by an attorney" printed in the footer, so prospects see the real thing and the truth about it.
   Alternative: the demo shows nothing until approval. (Palm Shores, the only HOA demo, is on Essentials,
   which has no E-Sign, so the HOA wording cannot be shown either way.)
3. **Move-in or move-out report.** Recommended: apartments only. A condo or HOA does not usually inspect the
   inside of an owner's unit, and for apartments it is deposit evidence under Chapter 83, an attorney's
   question. Alternative: offer it to all types.
4. **Spanish.** Recommended: English only now; a Spanish form is a separate form with its own fingerprint and
   its own approval. Alternative: plan both languages before release.

## The design

**One definition per form** (plain data: title, purpose, the details a manager enters, words by community
type, and blocks: facts, answers, checkboxes, signature). One function turns a definition plus the values
into the PDF and the field list together. It refuses values the font cannot draw (not "?") and values over
their declared length, and it refuses a form that would not fit one page.

**Layout** (all measured, Letter, DejaVu Sans, which the flattener already ships): margins 54 pt;
association name 14 pt and address 9.5 pt, wrapping; title 20 pt; body 12/16 pt; captions 9 pt above each
line; answer slots 24 pt tall and full width, one per row, with 26 pt clear below; checkbox 24 pt square with
its sentence starting 58 pt to the right; signature 300 x 48 pt with "Date signed" beside it; grey 0.27
(about 9.7:1). Footer, inside the margins: the title and "Form page 1 of 1" (the certificate pages that follow
are not numbered), then the form code and the wording fingerprint.

**What the app fills, and from where.** The association's name, address and type come from the community
row, never from the request. The resident's name comes from the recipient the manager enters. The unit and
each form's details (documents given, items handed out, walk-through date and notes) are typed by the
manager in the send flow, capped in length, and printed in labelled places ("Documents (listed by the
association)"). There is no free note. The signing date is stamped by the server.

**The five forms** (all text is a draft for the attorney):

| Form | Code | Types | The resident does | Fields |
|---|---|---|---|---|
| Receipt for the association's rules (apartment: "...the community rules") | RR-1 | all | ticks "I got a copy of the documents listed on this form", signs | 3 |
| Pet registration | PET-1 | all | types kind, name, breed, weight; ticks "The facts I gave ... are true"; signs | 7 |
| Vehicle registration | VEH-1 | all | types make and model, color, plate, state; ticks; signs | 7 |
| Receipt for keys, fobs and remotes | KEY-1 | all | ticks "I got the items listed on this form", signs | 3 |
| Move-in (or move-out) condition report | MOVE-1 | apartment | ticks "I was shown the condition notes", may write what she sees differently, signs | 4 |

Words by type: unit / lot or home / apartment; "the association" / "the association" / "the management
office"; default documents "Declaration of condominium, bylaws, and rules and regulations" / "Declaration of
covenants, bylaws, and association rules" / "Community rules and policies". The pet form keeps a measured
space (about two lines) for the attorney's words on assistance animals; the move report keeps one line for
words about the deposit.

**How a manager tailors a form without breaking it (S10).** Only the details are editable, and the layout is
recomputed from them, so a field can never be left off its line. The form's own words are not editable in
this version; a manager who needs different words uploads their own PDF, as today. Each checkbox's spoken
label carries the list itself ("I got a copy of these documents: ...").

**How forms reach communities (S12).** They live in code. Every community sees the forms for its type in
E-Sign the day they are approved; nothing is written at community creation and nothing is backfilled. An
attorney's fix ships as a deploy, and requests already sent keep their own PDF (0063).

**The attorney gate.** A list in code records, for each form and community type, the fingerprint an attorney
approved, who and when. A form whose current words are not on that list is not offered to a real community,
and the send refuses it. A test fails if the words change without the list changing.

**Records.** The created event records the form code, the community type and the fingerprint (append-only
since 0109; it reaches the export's Details column). The subject defaults to "Pet registration, Maria Pena,
Unit 304", capped at 200; filing adds the completion date and puts it in Correspondence (apartments:
Move In/Out Docs for the report), looked up by name and left empty if missing. The record matcher stops
treating a filed E-Sign receipt as the association's Rules.

**Accessibility (interim).** The server adds a plain-text copy of the form (title, purpose, facts, the
sentences to tick) to the request's message, which the signing page shows as real text. Fields are listed
in reading order with unique labels. The PDFs are untagged; this is named, not hidden. A real text layer in
the viewer is a follow-up for all of E-Sign.

**Proof in the samples** (prototype in `templates-study/prototype/`): 13 renders, all passing:
- **S1, read back from the PDF:** every field equals a line or box drawn in the finished file (read with qpdf,
  independent of the generator). With lines moved 40 pt and squares 200 pt (the prosecutor's sabotage),
  every moved field goes red and the untouched signature and date stay green.
- **Keep-out:** no field, grown to 50 x 50 pt, covers printed words or another field. Moving one sentence
  20 pt closer turns it red.
- **No overlaps, margins, labels:** no two printed marks overlap (this caught a caption on a rule that every
  other check missed), everything sits inside the margins (this caught a 77-character association name
  running off the page), every label is present and unique per signer.
- **Fit at every declared maximum,** with the longest names: all five fit. Without the attorney's text,
  the pet and vehicle forms have 28 pt to spare at their maximums, the move report 18 pt.

## Build plan

Disjoint files, in order. Every slice: unit tests that go red when the line they protect is removed (named
in the commit), `pnpm typecheck`, `pnpm lint`, integration tests on the local database for slices 2 and 4,
a code review and a security review. No migration. Nothing reaches production users until teiku 2's answer
and an attorney's approval.

| Slice | What | Files | Needs |
|---|---|---|---|
| **1. The form engine** | definitions, words by type, layout and render, fingerprint, approvals list (empty), the read-back S1 test with pdf.js, keep-out, overlap, margins, labels, order, fit at maximums, glyph refusal; the flattener wraps before shrinking in a tall box (PROS-8) | new `apps/web/src/lib/esign/starters/**`, new `apps/web/src/lib/services/esign/starter-render.ts`, `esign-pdf-service.ts` (export the font loader; `layoutText`) | nothing |
| **2. The server sends a starter** | `starter: {key, unit, details}` branch on POST submissions (exactly one of template, document, starter); renders, uploads to a new `esign-starters/` folder that the `document` branch refuses; deletes the file if the send fails; created event data; subject; text copy in the message; approval gate; JSON preview route returning the PDF as base64 (no Storage), gated by `requireEsignSend`, `assertNotDemoGrace` and the E-Sign plan, rate-limited; font tracing for both routes in `next.config` | `api/v1/esign/submissions/{route,contract}.ts`, `services/esign/submissions.ts`, new `api/v1/esign/starters/[key]/preview/**`, `storage-validators.ts`, `next.config.*` | slice 1 |
| **3. Send a starter form (UI)** | "Starter forms" on the Templates tab (purpose, who signs, the attorney notice for managers); step 1's "Start from a starter form" opens a new send page (`PageLayout` form): recipient, unit, details, preview, send; "Send Again" on a starter request reopens it with the details, never the old PDF; one shared type-label map (PLAIN-1, -8) | `templates-view.tsx`, `builder/step-document.tsx`, new `app/(authenticated)/esign/send/starter/[key]/**`, new `components/esign/starter/**`, `submission-detail.tsx`, `template-detail-client.tsx`, `builder/step-recipients.tsx`, a new label map in `components/esign/` | slice 2 |
| **4. Filing** | date in the filed title; category by form; matcher veto for filed E-Sign receipts | `services/esign/filing.ts`, `packages/shared/src/compliance/record-matching.ts` | slice 2 |
| **5. Demo** | delete both seeds and the placeholder page; seed starter requests through slice 2's service with fixed paths; reset removes their files | `scripts/seed-demo.ts`, `scripts/reset-demo.ts` | slice 2, teiku 2 |
| **6. Help** | templates help names the starter forms and the attorney notice | `apps/web/src/content/help/**` (E-Sign articles) | slice 3 |

Slices 3, 4 and 5 can run side by side after slice 2. `ponytail:` per-request rendering parses the font on
every send; trigger: a render over 2 s at p95, or more than 1,000 sends a day, then cache rendered fonts or
store per-community frames.

## Follow-ups (not in this set)

A resident and unit picker, and bulk send (one request per resident), so a manager stops retyping
(MANAGER-1). A text layer in the signing viewer (A11Y-1). A signing page that fills "Date signed" without a
tap (PROS-10). A proxy inside Elections (teiku 1). A Spanish set (teiku 4).

## Questions for the attorney, per form

- **All:** May the form carry the association's name as sender and a neutral form code? Is any sentence a
  statement of law? Does a signed receipt create any duty beyond the governing documents?
- **RR-1 rules receipt:** Should it say signing is not agreement to rules not yet adopted? For tenants, can
  it sit beside a lease without becoming a lease term (§83.47)?
- **PET-1:** What words about assistance animals (§760.27, Fair Housing Act) belong on a pet form, if any?
  May it ask for weight and breed? May the association ask for vaccination proof for every pet?
- **VEH-1:** Is any towing wording (§715.07) needed or to be avoided on a registration?
- **KEY-1:** May it state a replacement charge, or only that the association sets one? Any deposit question
  for tenants (§83.49)?
- **MOVE-1:** How does a signed condition report bear on the deposit (§83.49)? Must it say it does not limit
  either side's claims? Must it avoid "as is" or release language?
- **Records:** Is any of these an official record under §718.111(12) or §720.303(4), and for how long?

## How far to trust this

- **Recall:** 5 of 5 sealed defects found by the seats. The prosecutor then found 26 more, 12 of them P1,
  so a third pass would probably find more.
- **Not done:** no physical phone or screen reader; no statute read in full by the judge (counsel and the
  defender read posted text and summaries; the 2026 Division proxy form was not compared); no competitor
  login; the prototype's read-back uses qpdf, and the real test will use pdf.js; no Vercel render.
- **Errors caught in our own work:** nine factual errors in the seats (listed in `defender.md`), and the six
  judge errors above.
- **Models.** Sonnet for nine seats, the defender and the dispute advocates; the top model for the legal
  seat, the prosecutor and the rulings.
