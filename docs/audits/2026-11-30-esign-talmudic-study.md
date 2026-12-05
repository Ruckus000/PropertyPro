# E-Sign: does it work as well as DocuSign?

Date: 2026-11-30. Reviewed at `97ffd38d7` (main). The findings describe that commit.

**Fixed since, on this branch (slices 1 to 3):** every P0 (C01 to C08, C10, C11, C58 to C60); C09, C12 to C17,
C19 to C21, C28 to C31, C33 to C38, C40 to C43 (C41 included), C46 to C48, C50, C61, C62, C67, C69, C70.
Partly: C45 (a typed signature still uses the device's script font), C49 (the PDF is no longer handed out; the browser
error tool may still see signing paths), C53 (role slugs gone; one name per thing not done).
C18 is half done (the words; nobody is emailed a copy yet) and C22 is half done (the untrue promises are gone;
the real disclosure is not built). **Still open, slices 4 to 9:** C18 (copy), C22 to C27 (except the parts above),
C32, C39, C44 (sorting done; filters and counts not), C51, C52, C54 to C56, C63 to C66, C68.
A review of the fixes found 20 more problems, three of them P0 (a forged field id, an anonymous request that
hung finalization for minutes, form PDFs that could never finish). All 20 are fixed.

Every difficulty, its answer and its ruling: [study findings](2026-11-30-esign-study-findings.md).

**Slice 4 built 2026-11-30 (C18 copy, C26, C47, C64, C68).** Invitations go out as one batch and by turn;
completion, decline, cancel and a failed finalization are emailed; each signer can download the signed PDF
from their own link for 30 days; Send cannot make two requests; replies reach a current manager. An
independent review found 25 more problems (3 P1), all fixed except one half of one: a one-after-another
request sent before this change invites its later signers a second time at their turn. Not proven: delivery
through the real Resend service, and bounces, which nothing reads.

**Slice 5 built 2026-12-01 (C21, C24, C27, C43, C44, C63, C65, C66; teiku answer 2).** An optional code,
emailed to each signer's own address, now stands between a link and the document; the manager turns it on
or off per request, sends a new one, or lets a named person through, and each is recorded. The manager no
longer holds anyone's link: getting one is a recorded step. A signer can be corrected (the old link dies),
an invitation resent, the expiration moved (an expired request reopens), and a request canceled with a
reason or sent again. The list pages and has Declined and Canceled. After a downgrade a request can still be
read, finished and canceled. A resident's card names the document and the person they wait for, on the
apartment dashboard too, and a support session gets no link. Needs migration 0108. Two independent reviews
found 2 P1 and 6 P2 in security and 14 in wording and access; all were fixed, one UX finding was wrong.

**Slice 6 built 2026-12-02 (C22, C23, C50; teiku answers 4 and 5).** A finished request's PDF ends with a
certificate page: each signer's name, email, time, IP, device, how they were identified, the consent wording
and its version, and the SHA-256 of the PDF that was sent. The request page shows the signed file's SHA-256
and checks a copy in the browser (nothing is uploaded). Before the first field the signer reads "About signing
electronically", one entry per ESIGN 7001(c) item that applies, and can choose "Sign on paper instead", which
closes the request, tells the sender, and is recorded. Every consent stores its version and the disclosure
shown, and a page showing older words is refused. Completed, declined and failed are in the audit log, and the
timeline names paper, consent and completion and shows where each signer acted from. C50: slice 5's
conditional write already holds (8 loads at once write one "opened"); nothing more was needed. Migration 0109
makes `esign_events` refuse UPDATE, DELETE and TRUNCATE, except for demo communities, which the nightly
reset clears. None of this is legal advice; the wording was written without an attorney.

**Slice 8 built 2026-12-03 (C20, C33 to C36, C38, C45).** Slices 1 to 6 had already fixed most of these;
each was measured again on the live page (375 portrait, 812x375 and 667x375 landscape, 768, 1440, 200% and
400% zoom, axe at each) and only what was still wrong was changed. The footer stays pinned only on a window
taller than 32rem: at 400% zoom it covered 43% of the window and on a phone on its side 22%; now it sits after
the consent box there, and axe's one target-size failure at 400% is gone. On a phone on its side the signature
dialog showed half the pad with Undo and Clear below it; Undo and Clear now sit above the pad, the pad and the
dialog's chrome shrink, and pad, Undo, Clear and Confirm are all on screen at 812x375 and 667x375. At 400% the
pad still needs a scroll inside the dialog; Type needs none. The page arrows are 44px on a phone. "Change
signature" was coral at 4.28:1 on the page sand and is now the link colour. The tab title names every state
(it said "Sign ..." after signing, and "PropertyPro Florida" on a dead link). The dialog opens on Type with the
name filled in; when the document has initials, the same Confirm adopts initials made from the typed name,
and each initials box then takes one tap: about 6 taps for the study's tenant, against 11. A typed signature
is drawn in the Fraunces italic the app already ships, after it loads, so it no longer depends on the
device's script font. No server, consent, code or certificate behavior changed. Not done: a real VoiceOver or
TalkBack session and a physical phone; the page was driven in Chromium with phone viewports and touch.

**Slice 9 built 2026-12-04 (C32, C41, C51, C53 to C56).** The last slice. C32: reminders asked for at once
could all pass the cap of 3; one is now taken by a conditional update before the email and given back if the
send fails (six at once send three, on a real database and on a running server). C41: a placed field resizes
by its corner, and a chosen field type stays chosen until another is picked or Escape. C51: the viewer no
longer reads every page before showing the first, and the signature dialog loads apart from the signing page;
nothing was timed. C53: roles are shown in words, the breadcrumbs say Requests and Send for signature, and the
signed-in buttons use one style. C54: the recipients step uses the app's controls, and no recipient colour is
red, orange or green. C55: step 1 of a send can start from a template; help explains Processing, Processing
failed and Expired. C56: the signing and template help match the product. The cancel reason on the signing
page lost its side stripe. C52 needed nothing. A code review found 3 P2 and 5 smaller problems in the first
cut, all fixed; a security review found nothing the slice introduced. Not done: the public signing page keeps
sentence-case buttons, because the consent disclosure quotes "Sign on paper instead"; the selected-field
panel and the library picker keep their own controls; help screenshots were not recaptured.

## Verdict

**No. On core jobs it is not close, and the reason is not the design.** The manager pages are
tidy, the invitation email is good, and the double-signing guard holds. But the act of signing
and the act of preparing a request both fail on ordinary input, and several failures are
reported as success.

A resident on an iPhone cannot draw a signature, and typing "204B" leaves "2". If they upload a
photo of their signature as a JPG, the page says "Signing complete", the request is marked
completed, the file is hashed and stored, and **the signature line is blank**.

**No customer has been harmed.** Production holds one request, in a demo, still pending. No JPG
marks, nothing stuck (one read-only count, 2026-11-30).

70 cases were judged from 186 difficulties (173 from sixteen seats, 12 from the prosecutor, 1
from the reproducer): **13 P0** (12 distinct, since C58 is part of C07), **28 P1**, 19 P2, 9 P3,
1 rejected outright. 46 were upheld as raised, 23 narrowed. 22 individual findings were thrown out
as false, duplicate or not a gap.

## The P0 list

Each was reproduced by an agent that did not raise it, with a control showing the method could see
correct behavior. "Production build" means `next build` and `next start` on a local database, so
these are not development-mode artefacts.

| Case | What happens | Reproduced on |
|---|---|---|
| C02 | The default **Draw** tab never works, by mouse or finger: no ink, Confirm never enables | production build, iPhone Safari |
| C03 | Every change reloads the PDF and removes the field being typed in. One character survives | production build, iPhone Safari |
| C01 | A **JPG** (or any non-PNG) signature ends "completed" with nothing on the signature line | production build |
| C04 | One character outside Western European (Ł, Hebrew, Chinese, emoji) in any text field destroys the document for **every** signer | production build |
| C05 | A password-protected or corrupt PDF is accepted at upload and send, and fails after everyone has signed | production build |
| C06 | A failed or stuck document has no way out: no retry, cancel, remind or download. A reload tells the signer "Signing complete" | production build |
| C08 | After one person declines, the others can still sign the dead request and are told it worked | production build |
| C10 | On rotated or cropped pages (ordinary scans) the mark lands elsewhere or sideways, and the request still completes | production build |
| C07, C58 | Two recipients with one role share every field, and one person's signature overwrites the other's. The builder's **own default roles** collide after one remove and one add | live, pixel-counted |
| C11 | A document chosen from the Documents library can never have a field placed on it | live |
| C59 | Change the PDF after placing fields: the old fields stay on pages that do not exist, Send works, and nobody can ever sign | production build |
| C60 | Every checkbox is compulsory, so a For/Against proxy can only be finished by ticking both | production build |

## Scorecard against DocuSign

Seats' average (0 to 4, 4 = as good as DocuSign) and the judge's ruling. DocuSign's behavior is from
its own pages, read in full where marked [D].

| Standard | Seats | DocuSign | Ours today | Cases |
|---|---|---|---|---|
| M1 Reach | 2.2 | Email, consent tick, signing [D] | Opens with no account. Dead links name nobody. Ten page views a minute per address, shared by a clubhouse | C21 C48 C68 |
| M2 Trust | 1.5 | History, certificate, disclosure, report abuse on the page [D] | Good email. The page names no association or sender, and replies reach nobody | C20 C47 C68 |
| M3 Fill | 1.5 | Next field, Finish shows what is missing, leaving warns, Finish Later saves [D] | One character per tap, silent disabled Finish, reload discards all | C03 C15 C16 C17 C60 C61 |
| M4 Sign | 1.4 | Name prefilled, style, draw or upload (GIF, JPG, PNG, BMP). Adopted once [D] | Type only, not prefilled. Draw dead, JPG vanishes. About 11 taps against about 5 | C01 C02 C45 |
| M5 Phone | 1.2 | Responsive signing | Footer takes 37-47% of the screen, fields 12-20px tall, Safari zooms and pushes Finish off | C33 C34 C35 |
| M6 Access | 1.4 | WCAG 2.2 AA aim, VPAT | Signer can finish by keyboard through Type. The sender cannot place a field. At 400% zoom the document is hidden | C33 C36 C37 C38 |
| M7 Copy | 1.2 | Confirmation, download or print, copy emailed to all [D] | "You have already signed". No copy, ever, to anyone | C18 |
| M8 Prepare | 1.8 | Upload, template or draft. Password files refused | Upload works. Library dead, edits dropped, no draft, bad files accepted | C05 C11 C29 C40 C59 |
| M9 Place | 1.0 | Recipient, required, scale, tooltip, position per field [D] | Lands up to 60px off. No resize, required, label, reassign or **delete** | C07 C12 C41 C70 |
| M10 Act | 1.9 | Auto reminders, expiry warning, correct, resend, void with reason [D] | Remind (3) and cancel. A wrong email means starting again | C27 C44 |
| M11 Told | 1.3 | Completed, declined, voided, your turn [D] | Invitation and reminder only. A failed invitation is silent | C26 C64 |
| M12 Fidelity | 1.2 | Signature as adopted | Right on upright pages of any size (measured). Wrong on rotated and cropped. Stretched, white box, text overflows | C10 C13 C46 |
| M13 Nothing lost | 1.2 | No official statement | Double submit and two last signers are safe (measured). The rest of the list above is not | C01 C04 C06 C08 C09 |
| M14 Prove | 1.1 | Certificate with IP, image, times, accepted disclosure [D]. Sealed PDF | No certificate, no seal. A correct hash nobody is shown. Consent text promises what does not exist | C22 C23 C24 C67 |
| M15 Keep | 1.0 | Folders, search, download [D] | Signed file reaches neither Documents nor the "every record we hold" export. Named "Request #149" | C25 C28 |

### What is genuinely good, and must survive the fixes

- Three simultaneous submits give exactly one signature and one event. Two last signers at once always finish.
- The layout and PDF path are captured at send, so a later template edit cannot change a live request.
- Marks land to within 1% on Letter, A4, Legal, landscape and page 60 of 60. The stored hash matched the file in 16 of 16 runs.
- Links carry about 244 random bits, the bucket is private, and no cross-association read was found.
- The invitation email, the empty states and the disabled-Next reasons in the builder.

## Themes

1. **Success is reported before it is true.** C01, C06, C08, C09, C10, C19. The state changes first and
   the document follows, if it follows.
2. **The happy path was only ever tested one way.** The browser test types a signature on an upright
   page with Playwright's `fill`, which sets a value in one event. Draw, upload, keystrokes, rotation,
   roles and the library were never exercised. The PDF tests mock the PDF library, and four tests pin
   the wrong behavior (C69). That browser test's own comments describe swallowed clicks and a consent box
   that is "genuinely absent for a moment". C03 is a likely cause: the fields really were being removed.
3. **Roles stand in for people.** Fields, signatures and permissions hang on a free-text role. C07, C31, C42, C58.
4. **The request has no voice.** Nobody is told anything after the invitation. C18, C26, C64, C68.
5. **Promises with no mechanism.** Withdraw consent, request paper, "every record we hold", executed
   documents in the library, "only the fields you give them", "Save changes". C22, C25, C07, C29, C56.

## Disputes and rulings

Each had two advocates and both had to name the argument they could not answer.

1. **Consent: shrink or grow?** Both sides ended in the same place. *Ruling:* one line in the footer, the
   full disclosure in a sheet **before the first field**, a version recorded with the consent, and no
   promise without a working path. Minority: showing it at Finish is enough. Wording is an attorney's.
2. **Identity: ease or proof?** *Ruling:* no code for ordinary requests. Remove "Open signing page",
   keep "Copy link" behind a confirmation that is recorded on the request. An optional emailed code, off
   by default, is yours to decide. Minority: remove Copy link too.
3. **Phone: guided list or the real page?** *Ruling:* the real page, with zoom, a Next field control, 44px
   hit areas and a footer that does not cover it. Minority (strong): a field-by-field list with the document
   one tap away. Revisit if phone signing is measured as abandoned.
4. **Filing: automatic or chosen?** *Ruling:* put signed files in the export now (no dispute). Automatic
   filing into Documents is yours to decide; neither side could show every reader is safe.
5. **Turn E-Sign off, or fix forward?** The fix-forward side conceded that if any signature-losing defect
   has no one-line refusal, a gate is the only honest option. C02, C03, C59 and C60 have none. *Ruling:*
   fix forward **only if slices 1 to 3 land before the first real association sends a request**. Otherwise gate.
6. **Ceremony or quiet?** (seat 13 against seats 1 and 7) *Ruling:* quiet. One accurate moment at the
   end, naming the document and who was told. No animation.

### The owner's answers to the teiku questions (2026-11-30)

1. **Gate?** No. E-Sign stays on; fix forward.
2. **Emailed code:** yes, optional, and the manager controls it: on or off for each request, resend a code,
   and let a named person through without one (recorded). Slice 5.
3. **Filing:** automatic. A completed request is filed into Documents as a managers-only record; sharing it
   with owners stays a separate, deliberate step. Slice 7.
4. **Proof:** a certificate page with a hash. No cryptographic seal. Slice 6.
5. **Consent:** the safest path without counsel. The text stops promising anything the product cannot do
   (now). Then the real mechanism is built rather than worded around: a plain disclosure before the first
   field covering each ESIGN 7001(c) item, and a "sign on paper instead" action that stops the electronic
   request and tells the manager (slices 4 and 6). This lowers risk; it is not legal advice.

### Extras: keep or skip

Keep: print-and-sign fallback (owners without email), in-person signing at a meeting, Spanish for signers.
Later: bulk send. Skip: conditional fields, payments, SMS, ID checks, comments, delegated signing, PowerForms.

## Fix plan (slices 1 to 3 approved 2026-11-30)

Smallest complete changes, disjoint files, in order. Every fix gets a test that goes red when its line is
removed. Real PDFs, real keystrokes, real strokes: the mocked versions are how this shipped.

| Slice | Cases | Files | Needs |
|---|---|---|---|
| **1. The signing page works** | C02 C03 C01 (convert to PNG) C13 C15 C16 C17 C18 (words) C19 | `app/sign/**`, `signature-capture.tsx`, `pdf-viewer.tsx`, `use-esign-signing.ts` | nothing |
| **2. The server keeps what was signed** | C01 C04 C06 C08 C09 C10 C13 C14 C46 C48 C49 C62 C67 | `services/esign/{signing,completion,helpers}.ts`, `esign-pdf-service.ts`, sign route, new retry route, one log line in `middleware.ts` | one dependency: a Unicode font and `@pdf-lib/fontkit` |
| **3. Only a signable request can be sent** | C05 C07 C11 C12 C28 C29 C30 C31 C37 C40 C42 C58 C59 C60 C61 C70 | `components/esign/builder/**`, `template-field-editor.tsx`, `field-*.tsx`, `lib/esign/builder-state.ts`, `services/esign/{submissions,templates}.ts`, their contracts | nothing |
| **4. Everyone is told, and gets the copy** | C18 C26 C47 C64 C68 | new `services/esign/notifications.ts`, `packages/email/esign-*`, a token download route | nothing |
| **5. The sender can act** | C21 C24 C27 C43 C44 C63 C65 C66 | `submission-detail.tsx`, `requests-view.tsx`, `request-row.tsx`, `signer-row.tsx`, cancel and remind routes, `my-pending.ts` | your answer to 2 |
| **6. Proof** | C22 C23 C50 | certificate page appended to the PDF, consent disclosure and version, append-only trigger | a migration; answers 4 and 5 |
| **7. Records** | C25 | `services/export/**` | answer 3 |
| **8. Phone and access** | C20 C33 C34 C35 C36 C38 C45 | `app/sign/**` (after slice 1) | nothing |
| **9. Polish** | C32 C41 C51 to C56 | help, names, controls | after the product is true |

C39 belongs to the app shell (page-kit batch 6). C69 is fixed inside whichever slice turns those tests red.

Slices 1 and 2 share no files and can run side by side. Slice 3 follows. C04 must ship with C03: today a
typed field keeps one character, which hides C04.

### Handoff notes that are easy to get wrong

- **C02:** create the pad from a callback ref. The effect runs before Radix's portal has mounted the canvas,
  so `canvasRef.current` is null and nothing ever re-runs it. Confirm must come from state set on stroke end.
- **C03:** hold `onDocumentLoad` in a ref inside `PdfViewer`. Memoizing it in the page only moves the trap.
- **C10:** map through the page's rotation and crop box. Test against a rendered page, not the formula.
- **C07:** refuse duplicate roles on the server as well as the builder. Unique roles need no migration;
  binding fields to signers would.
- **C28:** compare layouts by value. Postgres reorders JSON keys, so the text comparison is never true.
- **C13:** the server stamps the date, in the association's time zone. Keep C61's typed date separate.
- **C70:** the drag library swallows the click. It needs an activation distance.

## How this was done, and how far to trust it

- **The standards were fixed first.** Seat 0 built the benchmark from public sources and could not render
  DocuSign's support pages, so the judge read the key pages in full in a browser. One citation was dropped
  (it described Web Forms, not signing), and pass lines stricter than DocuSign were removed. Seat 0 skipped
  one of its two skills (deep-research); the judge's reading replaced it rather than a rerun.
- **Recall.** 14 defects found while planning were sealed from the readers. The 14 blind seats found 10 in
  full, 3 in part and missed 1 (C11). Two seats were added, and both blind spots closed.
- **What sixteen seats still missed:** 13 cases, found by the prosecutor (12) and the reproducer (1), two of
  them new P0s. A third pass would probably find more.
- **Ours, not the product's:** early runs hit our own rate limiter and were rerun, the blue boxes in some
  pictures are test signatures, and the "N" badge is a development marker.
- **Models.** Sonnet for readers, defender, advocates and reproducers. The top model for the evidence seat,
  the prosecutor and the rulings.
- **Skills.** Every skill in the plan was loaded by a seat and reported one rule it applied, except
  deep-research (above). The impeccable detector ran and returned nothing, which is not a clean bill: it does
  not judge layout.
- **Not done:** no real VoiceOver or NVDA session, no physical phone (iPhone Safari was the Simulator), no
  Android, no real email delivery, no test of the host's body-size limit, no Acrobat check, no timing of
  page load. C63 to C66 and C68 were read, not run. Legal points are flags for an attorney.
