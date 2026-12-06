# E-Sign starter forms: design review (Talmudic study)

> **Round 2 (2026-12-06) supersedes the layout rulings R4 to R8 below.** The owner rejected the
> round 1 mockups. Ten real forms were then studied first (HUD-90106, IRS W-9, Opportunity Home San
> Antonio vehicle registration, SF Housing Authority key return, Texas TDHCA acknowledgement, Town
> of Miami Lakes decal application, Topeka Housing Authority key receipt, a condo pet registration,
> Florida Realtors RCD-8, a condo pet policy). The strong ones share: answers in ruled boxes with
> the label inside the top-left corner, W-9 style part tabs, a form-number and revision corner, a
> centered title, tables for lists, a "Sign here" block, short instructions up front, a control
> footer. The redesign follows those conventions:
>
> - **G1** Boxed cells on four 132 pt columns (528 pt measure); dividers only on the grid, plus two
>   50 pt left stubs (tick, "Sign here") that share one edge; outer frames 1 pt, dividers 0.5 pt.
> - **G2** Printed facts in 32 pt light-gray boxes; every resident box at least 50 pt tall, and the
>   field rectangle is the whole box (no keep-out needed).
> - **G3** Labels 7.5 pt black in the top-left corner, hints 7 pt italic; every value 11 pt regular,
>   16 pt below its label.
> - **G4** Issuer block left (logo first when present), form box top right, 2 pt rule, centered 16 pt
>   title, control footer.
> - **G5** "Before you begin" first, then Resident, the subject (a table for lists), Certification
>   and signature last.
> - **G6** Tick row with the box in a 50 pt stub, then "Sign here": signature box with a signing
>   line, date signed, printed name and home under them.
>
> A blind forms-designer critique against HUD-90106 and the W-9 shaped G1 to G6; one point was
> declined (reserving an empty logo slot on forms for communities without a logo). Engine note: the
> signing page draws each field box over the whole cell, so on screen it covers the cell's printed
> label, which still shows as the input placeholder; a clear fill for starter boxes would keep the
> label visible. Working files: session notes `design-review/round2/`, `comparables.md`,
> `compare-round2.png`.
>
> **Built (2026-12-06, owner: "Yes, build it").** The round 2 layout, R1 (Liberation Sans with a
> DejaVu Sans fallback for a whole string), R10 (the notice slots, drawn on drafts), R12 (contact
> line, left out rather than fatal), R14 to R16 (form box, edition, control footer, reference
> `R-XXXX-XXXX` taken from the request key's id), R17 (field lists; documents, keys and rooms are
> list details the manager adds row by row), R18 (the hash ignores `span`, `spans`, `boldFirst`;
> all 13 fingerprints re-based), R19 (the flattener's answer style, left-aligned signature and
> vector tick, gated to the `esign-starters/` storage folder), R21 (the stamped date and the
> signing page's preview read "December 5, 2026" on every e-sign document), R24 (maximum-value
> renders of every form and type fit one page). The signing page draws a starter form's boxes
> clear (`boxedForm`). Limits set by measurement: documents 8 rows (edition 30 characters), keys
> 8 rows, rooms 6 rows (area 20, condition 70). **Not built:** the logo slot (R13), the phone
> prompt strip (R20) and the certificate footer (R22).

Date 2026-12-05. Branch `dev/esign-starter-templates-8e44ff` at 048db0302 (PR #1619, not merged).
Follows `docs/audits/2026-12-05-esign-starter-templates-study.md`, which chose the five forms.

The owner's request: "I want the quality of the templates to match the quality of professional
documents ... I want the templates to be useful and look professional."

## Verdict

The forms are correct but look like wireframes. One font weight, hairlines that vanish in a
photocopy, every answer on the same full-width line, a tick box floating 34 pt from its sentence,
signature and date on different lines, no printed name, no edition, no reference that ties the
paper to the record, and receipts that stop halfway down the page. The structure (letterhead,
title, purpose, sections, facts, tick, signature, footer) is sound and stays.

The proposed design fixes all of that with no font download and no migration. Mockups of all five
forms, blank and signed, were drawn with pdf-lib (the same engine the product uses) and fit one page
at a realistic worst case (a 77-character community name). Every field still obeys the 50 pt
keep-out rule that makes the form signable on a phone.

Two findings reach beyond the PDF: on a 360 px phone the signing page draws the form at 0.48
scale, so the sentence a resident agrees to is 5.8 px tall and the tick box beside it shows no
words (every e-sign document, not only starter forms). And the flattener shrinks a long typed
answer down to 6 pt, or 1 pt in one branch.

## How the study ran

- **Standards** fixed before any reader started: D1 to D16 (hierarchy in grayscale, one grid, a
  complete-looking page, answer spaces that fit, document control, issuer identity, signature
  conventions, a finished-looking signed copy, print and scan legibility, phone signing,
  usefulness, one system, feasibility, accessible PDF, restraint), on top of the earlier S1 to S17.
- **Sealed judge findings**: 15 written by the judge after looking at the renders and before any
  seat reported, to measure recall afterwards.
- **Nine blind seats** (Sonnet), each one angle: TYPE (typographer), GRID (layout), FORMS (forms
  designer, Jarrett/GOV.UK school), IDENTITY (letterhead), CONTROL (records manager and
  paralegal), SIGNER (a 70-year-old resident on a phone, and on paper later), OFFICE (Florida CAM
  and apartment manager, compared against public forms), PRINT (accessibility, photocopy and fax),
  ENGINE (what pdf-lib and the code allow, and what each change costs).
- **Prosecutor** (Opus, adversarial): checked the five most consequential claims against the code,
  listed 15 disputes, and named what all nine missed. **Defender** (ponytail): the smallest change
  set, and what to refuse.
- **Judge** (Opus): rulings below, then mockups drawn to the rulings and iterated until every form
  fit.

Working files (seat reports, renders, mockups, the mockup script) are in the session notes folder
`design-review/`, not in the repo.

## Recall against the sealed findings

All 14 valid sealed findings were raised by at least one seat. One sealed finding was **wrong**:
K7 said the signed copy prints the date signed as `2026-12-05`. That was an artifact of the render
harness; the server stamps every date-signed field itself as `Dec 5, 2026` (`helpers.ts:347-354`,
`dates.ts:36`). Three seats repeated the error from the renders; CONTROL, ENGINE and the prosecutor
caught it. The real defect is smaller: a short month on a page that writes other dates in full.

What the seats found that the judge did not: hairlines that vanish in a copy or fax (PRINT,
measured on 1-bit proofs); the flattener's 6 pt and 1 pt shrink; the woff2 fonts crashing pdf-lib;
block layout properties (`cols`, `height`) being part of the wording hash; the real phone scale
(0.48, not 0.59); the pet form already overflowing with a long community name; community text in
Settings able to block every send; the missing edition; the receipt dispute box contradicting the
tick; an office-use panel printing empty forever; the date-signed tap costing a field slot; marks
added at finalize changing the signed face.

## Rulings

Severity: P0 must not ship, P1 must fix in this program, P2 should, P3 nice.

### Type and hierarchy
- **R1 (P1, D1, dispute D1). Font: Liberation Sans Regular and Bold.** OFL 1.1, already on disk
  (`pdfjs-dist/standard_fonts`, about 139 KB each), Helvetica-class: the classic look of business
  forms. Measured: 669 glyphs, Latin-1, Latin Extended-A, Greek and Cyrillic; no U+2713 and no
  Vietnamese. The tick is drawn as a vector path, so the missing glyph does not matter. Any printed
  value Liberation cannot draw is drawn whole in DejaVu Sans instead (a per-string fallback), so the
  set of names a form accepts does not shrink. The vendored Inter, Geist and Fraunces woff2 files
  cannot be used: pdf-lib crashes on the subset (in a timer, uncatchable) or paints nothing
  (ENGINE-1, reproduced by the prosecutor). IBM Plex (TYPE) and DejaVu Bold (IDENTITY, FORMS,
  defender) both need a download; they are the owner's choice (question 1).
- **R2 (P1, dispute D2). Weight goes to structure on the blank form and to answers on the signed
  copy.** Title 21 pt Bold, issuer 14 pt Bold, section heads 11 pt Bold. Labels 9 pt Regular, dark
  gray; hints 8.5 pt lighter beside the label; printed facts 11.5 pt Regular ink; the resident's
  answers 11 pt Bold pure black, so the office's words and the resident's are told apart without
  colour (the move report's notes against the resident's note).
- **R3 (P1, D10). Print standard (PRINT).** Writing, signature and date lines at least 1.0 to 1.25 pt
  near-black; boxes 1.0 pt; no gray lighter than 0.30 for text or rules; footer 8.5 pt; values never
  below 9 pt (wrap to two lines before shrinking); answers at least 4 pt from any box edge. The
  0.6 gray section rule never survives a copy and goes.

### Layout
- **R4 (P1, D2, dispute D3). Grid: 12 columns of 31 pt with 12 pt gutters on the 504 pt measure.**
  Text starts on three edges only: x 54, 226 and 398. The date column is x 398, 160 pt wide; the
  signature line runs from x 54 for 332 pt.
- **R5 (P1, D4). Short answers share rows**, kept in a `render.ts` table keyed by field id, not in
  the definition (so layout tweaks never touch the wording hash). Units sit outside the line
  ("lb"). Frees about 130 pt on pet and vehicle.
- **R6 (P1, D5, P-16). Numbered parts.** Each section head is an ink square with a white number,
  then the name in Bold sentence case, over a 1 pt rule: "1 Your details", "2 Your pet", "3 Sign".
  Replaces the gray caps overline, which reads as a web dashboard.
- **R7 (P1, D8, D2). Signature block pinned in the same place on every form** (part "Sign"): the
  signature and date lines share one baseline at y 110 pt; the signer's name and home print under
  the signature line ("Maria Pena · Unit 304"). Captions "Signature" and "Date signed".
- **R8 (P1, D4, D9). Declaration panel.** The tick box and its sentence sit in one bordered panel
  with a divider, so the 50 pt keep-out reads as a tick column instead of an accidental gap. The box
  is 24 pt, top-left, and its 50 pt growth stays inside the panel.
- **R9 (P2, D3, dispute D4). Receipts may be short.** No "missing or different" box on a receipt:
  the resident would tick "I got the items" and write that they did not (prosecutor P-18). Receipts
  are filled with useful office facts instead: an itemised table for keys (quantity, item, number or
  tag), the document list with editions for rules, "Given by". The pinned signature part makes the
  remaining space read as deliberate (the rules receipt keeps a 157 pt band, under the 20% line).
- **R10 (P1, dispute D7, P-22). Two named notice slots**, the attorney chooses: a lead notice after
  the purpose line (pet: assistance animals, read before the pet facts) and a pre-signature notice
  above the tick (move report: deposit). A printed `notice` block kind is added, so an approved form
  prints the attorney's words in the same slot the draft reserves; nothing reflows.
- **R11 (P1, P-17). No "For office use" panel.** It would print empty forever on an e-signed form.
  What the office knows before sending is a printed fact typed at send; what it decides later lives
  in the app.

### Identity and document control
- **R12 (P1, D7). Letterhead**: issuer name Bold 14 pt; address; a contact line from
  `contactPhone`, `contactEmail` and `officeHours` (on the community row today, never printed);
  a 1.25 pt rule. A community-sourced optional line that cannot be drawn or would overflow is
  **omitted, never fatal** (P-14). Overflow messages name the community name or address when that is
  the cause (P-13).
- **R13 (P2, D7, dispute D12). Logo slot** at the right of the letterhead, at most 140 x 46 pt,
  contain-fit, right-aligned, from the community's branding logo converted to PNG with `sharp`; no
  logo draws nothing; any failure falls back to no logo. Black ink only; no brand colour (IDENTITY,
  defender).
- **R14 (P1, D6, P-15). Edition.** The title row carries "Form PET-1" and "Edition: December 2026" at
  the right, where a clerk looks first. The edition is tied to the approval record. The hash stays
  in the footer as a control mark, grouped (`3FD6-8168`) to stop OCR misreads.
- **R15 (P1, D6, dispute D8). Reference.** A short reference `R-XXXX-XXXX` (8 hex characters of the
  request's external id) prints in the footer of the form page, beside the full id on the
  certificate, and in the filed record's description. The id is computed before the PDF is drawn
  (it is a hash of the `requestKey` the send page always sends); the demo seed mirrors this.
- **R16 (P2, dispute D11, P-21). Footer**, 8.5 pt, two lines: issuer and form title, then form code,
  wording and the draft notice; at the right "Form page 1 of 1" (true: the form is one page) and the
  reference. Nothing new is written on the signed face at finalize; certificate pages number
  themselves ("Certificate page 1 of 2") instead.

### Usefulness (OFFICE, FORMS; the 8-field cap holds)
- **R17 (P1, D12, dispute D5).** Each form stays within 8 resident fields:
  - **Pet**: kind, name, weight (lb), breed and color, rabies shot good until; tick; signature; date
    (8). "Use one form for each pet" joins the purpose. No attachment promise (the product cannot
    take one, S16).
  - **Vehicle**: make and model, year, color, plate, state; tick; signature; date (8). Parking space
    or permit is typed by the manager at send and printed as a fact.
  - **Keys**: manager enters items as rows (quantity, item, number or tag); "Given by" printed.
    Resident: tick, signature, date (3).
  - **Rules receipt**: manager lists documents one per line (with edition dates); "Given by".
    Resident: tick, signature, date (3).
  - **Move report**: the manager enters notes room by room (area, what was noted); walk-through date
    and who did it print in the details row. Resident: tick, an optional "Anything you see
    differently?" box (inset, 50 pt), signature, date (4).
  - No resident phone field (the app holds contact details; S11).

### Engine and scope
- **R18 (P1, D14, dispute D6). Wording hash covers words, not layout.** Strip `cols` and `height`
  from `wordingText`; keep field ids, `required` and block order (they change what is signed).
  Every printed fixed word (section names, "Sign", "Given by", "Edition", "Reference") is a hashed
  constant. Re-base all 13 fingerprints once, before the first approval (free today:
  `STARTER_APPROVALS` is empty).
- **R19 (P1, D9, dispute D10). Flattener answer style is gated to starter forms**: Liberation Bold
  11 pt, pure black, baseline 5 pt above the rule, inset 4 pt, 9 pt floor with wrap, signature drawn
  left-aligned on its line. Uploaded templates keep today's maths, so the pinned numbers in
  `esign-pdf-render.test.ts` stay green. The vector tick is safe for every document.
- **R20 (P1, SIGNER-1; P0 asked, ruled P1 as shared).** A prompt strip on the signing page shows
  the active field's real words at 16 to 18 px (the tick sentence in full; a text field's label
  that stays after typing). This is the one fix for the unreadable sentence on a phone; no printable
  size reaches 16 px at 0.48 scale. Every e-sign document benefits.
- **R21 (P2, dispute D9). One date voice: long month** ("December 5, 2026") for the stamped date,
  product-wide. Completed and in-flight requests keep the value they stored. Owner decision
  (question 2).
- **R22 (P2, D6, P-20). Certificate house style**: the same two-line control footer and page
  numbers on every certificate page; the form code, wording and reference in "The document" block.
  Shared with every e-sign document. The certificate's opening sentence is legal in nature: flagged.
- **R23 (P3, D15). Accessibility**: title, language and author set; the PDF stays untagged and that
  is named as a known gap (tagging with pdf-lib is a one-to-two day spike, not in this program).
- **R24 (P1, P-23). Worst-case tests**: a maximum-values render for every form and community type,
  plus the long-name and long-address case, must fit one page and pass the keep-out checks.

### Refused or deferred
- A font download (IBM Plex or DejaVu Bold) unless the owner chooses it (question 1).
- A brand colour on the form. An office-use panel. A dispute box on receipts. A "what happens next"
  paragraph on the page (promise words; the signing page already says it). PDF tagging.
- Dropping the date-signed field so the server stamps without a tap (P-19): a shared engine change
  with signing-page and certificate effects; recorded as a follow-up.

## Build plan

Five slices, in this order. A to C touch starter forms only; D and E are shared with every e-sign
document and each is its own change. No migration in any slice.

| Slice | What | Scope | Main tests |
|---|---|---|---|
| A. Look | Liberation Regular and Bold flat in `apps/web/assets/fonts/` with the OFL license; `renderStarter` takes `{ regular, bold, fallback }`; type scale (R2), print standard (R3), grid and edges (R4), shared rows table (R5), numbered parts (R6), pinned signature block with printed name (R7), declaration panel (R8), letterhead with contact lines and omit-not-fatal (R12), edition and footer (R14, R16 without the reference), overflow messages | starter render only | all existing starter tests updated; worst-case renders (R24); S1 rectangle equality and keep-out on every form; Vercel trace check that the new fonts ship (`.nft.json` of the four traced routes) |
| B. Content | Wording and definition batch, one re-hash (R18): field lists (R17), list-type details for documents, keys and room notes, "Given by" from the sender's name, the two notice slots and the printed `notice` block (R10); send-screen inputs for list details; hash strips `cols`/`height` | starter definitions, send screen, preview | 13 fingerprints re-based once; field cap 8; text-copy coverage; send-page tests |
| C. Reference | Compute the external id before render; print `R-XXXX-XXXX`; pass it to `createSubmission`; same in `scripts/seed-demo.ts`; filed-record description (R15) | send path, seed | the printed reference equals the stored id; replay with the same `requestKey` keeps it |
| D. Signed copy | Starter-gated answer style in the flattener and vector tick (R19); logo slot (R13) | flattener (gated), render | pinned flattener numbers unchanged for uploaded templates; new starter cases; logo failure falls back |
| E. Shared polish | Signing-page prompt strip (R20); long-month date (R21, if approved); certificate footer and page numbers (R22) | every e-sign document | signing-page tests; date assertions updated; certificate page arithmetic with 30 signers |

Each slice gets the usual code review and, for C and E, a security review; every slice is proved
with rendered PDFs (`pdftoppm`) at the 13 form-and-type pairs and on a phone-width signing page.

## Questions for the owner (teiku)

1. **Font.** Liberation Sans, already on disk, no download (recommended); or download IBM Plex Sans
   (a more distinctive business face, about 0.5 to 0.7 MB for three weights, coverage unverified);
   or download DejaVu Sans Bold (same family as today, wider pages).
2. **Date signed in full** ("December 5, 2026") on every e-sign document (recommended), or only on
   starter forms.
3. **Community logo on the forms** when the community has one (recommended), or never.
4. **Signing-page prompt strip** (every e-sign document) inside this program (recommended), or as a
   separate change.

## Questions for the attorney (added by this review)

- The two notice slots: which notice goes where, and their words.
- Whether the tick and the signature are both needed (one commitment, two acts).
- Whether the signer's capacity (owner, tenant, occupant) must print under the signature.
- The pet form's rabies date: whether asking for it is appropriate in each community type.
- The certificate's sentence that it "is not a cryptographic seal or a digital signature".
- Whether the e-sign disclosure may start closed on a phone.
- Whether a draft's "not reviewed by an attorney" line should remain on a signed copy.

## How far to trust this

- The mockups are drawn by a scratch script with the product's engine and the proposed font, not by
  patched product code. Every number in them is what slice A must reproduce and test.
- Sizes on the phone are arithmetic from the signing page's CSS (0.48 scale at 360 px), confirmed by
  two seats and the prosecutor, not measured on a device.
- Print survival comes from 1-bit and 100 dpi simulations, not a real copier or fax.
- Public competitor forms were read through search summaries (OFFICE), not opened in full.
- Logo data on real communities, and whether the contact columns are filled and are the issuer's
  own, are unknown (no production read).
