# Page kit batch 9: the focus pages

Approved by the owner on 2026-12-10. Picker shows one row per community, and
Welcome uses sections with no boxes. Everything else here is my call, marked
"(my call)".

## Intent

Move the last four orientation pages onto `PageLayout` so that a signed-in
person sees one page shape everywhere:

- Community picker
- Welcome
- Claim root manager
- Join a community

Afterwards the page-template baseline holds no orientation page, and the
`page-header:exempt` escape hatch has no user left.

The binding rules are the six direction rules and the focus template
(`docs/superpowers/specs/2026-11-21-page-anatomy-design.md` §5.6): one centred
column (`max-w-2xl`), no side panel, and the main action in the column.

## Anti-goals

- A failed read drawn as good news. For example, Welcome must not tell a member
  who cannot read compliance that "Compliance tracking is not set up".
- Coral on anything but the one action to take, and links.
- A box inside a box.
- Changing who can open any page, or where any page sends people. Redirects,
  `returnTo` and the tenant-host links all stay exactly as they are.

## The pages

### 1. Community picker (`/select-community`)

The route keeps all its logic:

- auto-redirects for a single community and for tenants
- support scope
- `returnTo`
- tenant-host absolute links

What changes is what it draws:

- **Header:** `PageHeader` with the title "Choose a community" and the
  description "Pick the community you want to open." This replaces the literal
  `<h1>`, so the `page-header:exempt` line is deleted.
- **Unknown-subdomain warning:** goes in the `banner` slot with the same words
  as today.
- **The list (owner choice):** one `Section` holding one `SectionLinkRow` per
  community.
  - The row title is the community name.
  - The description is `<type> · <City, ST> · <role>`, with the parts that are
    missing left out.
  - The type is a word from `COMMUNITY_TYPE_DISPLAY_NAMES`. The coloured type
    chip goes: there is no categorical palette, and the chips' colours lie
    about meaning.
  - The href is today's `buildHref`, unchanged.
- **No communities:** a `SectionFirstRun` titled "Let's get you connected",
  with today's description and a "Join a community" button (filled, the page's
  one primary). The dashed box and its frozen `dark:` classes go, and the
  design-token baseline entry shrinks to match.

### 2. Join a community (`/account/join-community`)

The rollout plan placed this page in batch 8, which never built it. It moves
here.

- **Route:** `page.tsx` becomes a server page with a
  `// page-template: delegated to …` comment. It renders
  `components/join-requests/join-community-page.tsx`, which owns the
  `PageLayout template="focus"`.
- **Header (my call):** the title is "Join a community". The old "Join Another
  Community" was wrong for someone who belongs to none, which is exactly who the
  picker sends here. The description is "Find your community and ask its
  manager to add you."
- **Section "Find your community":**
  - The search field, then the results as rows. Each row shows the name and
    `<type word> · <City, ST>`, and member counts stay. The type word comes from
    `COMMUNITY_TYPE_DISPLAY_NAMES`; today's raw `condo_718` badge is a defect.
  - Each row has an outline "Request to join" button.
  - "Searching…", the failure line and "No communities found" stay as lines.
- **After choosing a community:** the search section is replaced by the section
  "Your details for <name>".
  - Its fields are Unit and "I am a(n)".
  - The select uses the shared `Select` primitive, or `border-edge-control`.
  - The section footer holds Back (outline) and "Send request" (filled).
  - A failed send shows an `AlertBanner` danger inside the section, with words
    from `failureMessage`. What the person typed is kept.
  - `useCreateJoinRequest` keeps its friendly-message map but throws
    `ApiRequestError`, so that `failureMessage` passes its words through.
- **After sending:** the success notice sits in the `banner` slot with
  `role="status"` and today's words.
- **Section "Your requests":**
  - One row per request: the community name, `unit · role · Sent <date>`, the
    reviewer's note, and the status as a `StatusGlyph` with its word.
  - The glyphs are: pending → `in-progress` "Waiting for review"; approved →
    `done` "Approved"; denied → `attention` "Not approved".
  - Loading shows a skeleton and a failure shows `SectionError` with a retry.
    When there are none, the section is not drawn.
- **Help:** the help capture manifest
  (`scripts/help-capture/manifests/resident/getting-started/join-community.json`)
  and its `.mdx` move to the new button words.

### 3. Welcome (`/welcome`)

`welcome/page.tsx` keeps its gates and reads and gains one prop,
`canReadCompliance`. It names `components/onboarding/welcome-screen.tsx` as its
delegate. `WelcomeScreen` owns a `PageLayout template="focus"`.

- **Header:**
  - The title is "Welcome, <first name>".
  - The description is "<Role> at <community>", followed by today's role
    sentence.
  - The community logo, when there is one, is the header `icon` at the place
    mark's size (my call).
  - The coloured initial-letter disc goes.
- **Section "Your community" (owner choice: rows, no cards).** The facts depend
  on the role:
  - **Owner:** the community (name, type, city); the latest announcement (title,
    "Posted <date>", a "View announcements" link); compliance.
  - **Board or manager:** compliance; the latest announcement as above.
    - The "Board responsibilities" card is dropped (my call). It was filler
      prose and a second link to the dashboard.
  - **Tenant:** your unit (unit, building, floor, or "Your unit will show here
    once it is assigned"); documents, with a "Browse documents" link;
    maintenance, with a "Submit a request" link.
  - **The compliance row:**
    - It is drawn only when `canReadCompliance` is true.
    - It reads "<score>% · <satisfied> of <total> items satisfied" with a
      "Review compliance" link. When nothing applies it reads "Not set up yet".
    - The Excellent / Good / Critical adjective and its colour go (my call).
      They are a coloured judgement outside the shared status vocabulary.
  - Links are coral text links (they are links). Each fact is a `SectionRow`.
- **Section "A few things to explore":**
  - Today's checklist items, one per row, each with a `StatusGlyph`
    `not-started` hidden-label mark.
  - The section is drawn only when there are items.
- **The button:** "Go to your dashboard" is the page's one filled button
  (shared `Button`, default size), at the end of the column. It keeps its
  bootstrap-then-navigate behaviour and its exact label, which the
  `onboarding-first-run` e2e relies on.

### 4. Claim root manager (`/dashboard/claim-root`)

The page's gate stays. `ClaimRootClient` owns the focus layout, the title stays
"Claim root manager", and the description stays.

- **Dispute section** (when `?dispute=` is present; first):
  - The title is "Dispute this claim" and today's sentence is the body.
  - The section footer holds the destructive "Dispute this claim" button.
  - The outcome replaces the button as a `StatusGlyph` with its word, inside a
    `role="status"` region.
  - A failure shows an `AlertBanner` danger with `failureMessage` words.
- **Section "Communities without a root manager":**
  - One row per community: the name, the slug as its description, and an
    outline "Claim" button.
  - A row's result replaces its button. Claimed → `done` "Claimed";
    already claimed → `attention` "Already claimed"; failed → `overdue`
    "Couldn't claim".
  - The section footer's note is "Claiming makes you the root manager. Other
    managers of the community will be notified." Its filled button is
    "Claim all".
- **Failed claim:** a failed `claimRoot` call is caught. Today it is an
  unhandled rejection that shows nothing. The failure shows as an
  `AlertBanner` danger at the top of the section, with `failureMessage` words.
- **States:** loading shows skeleton rows. A failed load shows `SectionError`
  with a retry. When there is nothing to claim, the section body is the
  sentence "None of your communities is missing a root manager." with no
  footer.

## Delivery

- **PR 1:** branch `page-kit/b9-1-picker-join`, pages 1 and 2.
- **PR 2:** branch `page-kit/b9-2-welcome-claim`, pages 3 and 4, plus the docs.

Each PR drops its pages' lines from `scripts/page-template-baseline.json`, adds
the e2e overflow blocks it can, and is photographed at 1440, 1280, 768 and 375
on the local sandbox before the owner sees it.

## Left to the builder

- Component file names.
- Whether `welcome-snapshot-cards.tsx` is rewritten or replaced.
- Test structure.
