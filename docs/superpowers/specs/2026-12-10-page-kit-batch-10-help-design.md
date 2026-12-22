# Page kit batch 10: Help

**Owner decisions:**
- **Spec decision 5 (from the page-anatomy spec):** the help side panel is retired, and the help dialog is the only in-app help surface.
- **2026-12-10:** Contact and the two statute pages move into the help center's reading frame.

Calls marked "(my call)" are mine.

**Binding sources:**
- `docs/superpowers/specs/2026-11-21-page-anatomy-design.md` §8 (Overlays, the Help row) and §9 (Help center).
- The six direction rules in `.claude/rules/design.md`.

## Intent

One way to get help inside the app. The help center reads like a calm reference book: rules and type, no cards. Every help page sits in one frame, so following a link inside Help never drops the reader back into the app.

## Anti-goals

- Changing any URL, or who can read which article.
- A help trigger that opens an empty dialog.
- A failed read drawn as "no results".
- Coral on anything but the one action to take, and links.
- Card grids.

## 1. The help dialog (PR 1)

- **Removed:** `components/help/help-widget.tsx` (the side panel) and every read of `NEXT_PUBLIC_HELP_DOCS_MODAL_ENABLED`, including the `next.config.ts` mapping and its comment.
- **Kept:** `HelpDocsModal` becomes the only surface.
  - It drops its `flagEnabled` prop. The shell mounts it, the deep-link handler and the page-header Help button whenever there is a role and a community. Those are the same conditions the dialog has today when the flag is on.
  - Where there is no community, the top-bar Help button and the `?` shortcut must not open an empty dialog (my call). Hide the top-bar button, and make `?` do nothing.
- **Openers:** the top-bar Help button, the page-header Help button, `?`, `?help=<category>/<slug>` links, and `LeaseRosterPage`'s `openArticle` all open the dialog. Their behaviour is unchanged.
- **Moved from the panel:** the Sentry `help_contextual_no_match` signal (after 3 consecutive routes with no contextual article). It is the only thing the panel had that the dialog lacks. It is sent from the dialog's contextual lookup, with the same event name and threshold, and the SDK is still imported on demand.
- **Overlay rules (§8):**
  - Titles in the sans face.
  - The header text action is a link.
  - Each list in the dialog (contextual, search results, featured) has an empty state and an error state in the code's own wording.
  - Fix only what the dialog breaks of these rules. No redesign of its content.
- **Loading:** the dialog stays on `next/dynamic` (`ssr: false`). Removing the panel's static import must not grow the shell.
- **Content that moves with it:**
  - The manager and resident `getting-started/getting-around.mdx` stop describing "the help panel", "Relevant to this page" and "Visit Help Center", and describe the dialog instead.
  - The `gs-helppanel` capture shots in both `getting-around.json` manifests target the dialog (`role=dialog`).
  - `media-index.json` entries stay consistent with them. `scripts/verify-help-content.ts` must pass.
  - `scripts/help-capture/FIRST-RUN.md` no longer mentions the flag.
- **Other references:** `.design-sync/` (entry, preview, notes and config) and the `LeaseRosterPage` comment are updated to match.
- **Production:** the panel is what anyone sees today when the flag is off or unset. After this PR every user gets the dialog. That is the owner's decision 5, and the PR body says so.

## 2. The help center (PR 2)

The help center is `app/(help)`. It keeps its own frame (`HelpCenterShell`): the sticky header with "Back to PropertyPro", the brand and the community, header search, and the topic sidebar beside the content (my call to keep the sidebar; the spec is silent on it). Each page carries `// page-template:exempt — help center reading frame (page-anatomy spec §9)`. Its lines leave `scripts/page-template-baseline.json`.

### Home (`/help`)
- **Header:**
  - A display-face `<h1>` from today's copy (`copy.heroTitle`, with `copy.who` above it as plain small text, not coral).
  - `copy.blurb`.
  - One large search field.
  - No gradient box. The header sits on the page with a rule under it.
- **Most-used guides** (my call to keep them): one group of article rows, not cards. Each row is the title (ink link, medium weight), the description, and the topic name as meta.
- **All topics:** groups in two columns from `cq-md`, one column below.
  - Each group has the topic name as a link and its guide count, a firmer rule (`border-edge-strong`) under the name, and hairlines between the article links.
  - The "All N guides" link stays.
  - No boxes.
- **Footer line:** "Can't find what you need?" with Contact support, plus Manage your community's FAQs for admins. It stays as it is.

### Topic (`/help/[category]`)
- The display-face `<h1>` and its description, then one group of article rows: title, description, read time. No box around the list.

### Search (`/help/search`)
- **Heading:** the result-count heading keeps `role="status"`.
- **Results:** one group of article rows, then "Answers from your community" (FAQ rows) when there are any.
- **No results:** one line with a link back to the topics. Not a box.
- **Failed search:** if the search can fail on the server, the page says so and does not show "no results".

### Article (`/help/[category]/[slug]`)
- **Reading column:** at body size, using `HelpArticleBody`'s content as it is today.
- **Callouts:** an icon, a leading word and a left rule. No tinted box.
- **Screenshots:** in a hairline frame.
- **Margin:** "On this page" and "Related" sit in the margin from `cq-lg`, and below the article under it.
- **End of the article:** Feedback, then the legal disclaimer in full.
- **Statute pills:** they stay links to `/help/statutes/[ref]`.
  - They are a neutral chip (ink text, hairline border), not brand-tinted.
  - Change only what the help center renders. The dialog's article body may share the component, so check both surfaces.

### Moved pages (owner decision)
`/help/contact`, `/help/statutes` and `/help/statutes/[ref]` move from `app/(authenticated)/help/` to `app/(help)/help/`. Their URLs do not change: route groups are not in the URL, and these static segments win over `[category]`. Each renders inside `HelpCenterShell` through `loadHelpCenterPage`, or the same context `requireHelpPageContext` gives, and keeps its access check.

- **Contact:**
  - The title is "Management contact".
  - Three label-and-value rows for name, email and phone. The email is a `mailto:` link and the phone a `tel:` link. "Not provided" where a field is empty.
  - With none set, the sentence "Contact information has not been added for this community yet." Admins also get the "Update contact info" link.
  - No box.
- **Statutes:**
  - The title is "Statutes & bills" with today's description.
  - One group of rows: the reference in mono, with "N guides" as meta.
  - Empty: today's sentence.
- **Statute detail:**
  - The title is the reference, with "N guides cite it." as the description.
  - Article rows: topic name, title and description, with read time as meta.
  - `notFound()` when there are none, as today.

The help center's breadcrumb (`HelpBreadcrumb`) names these pages under Help.

## 3. Manage FAQs (PR 3)

`/help/manage` stays in the app shell. It moves onto `PageLayout`; the template is the builder's call after reading `help-faq-manage-client.tsx`. List if it is a list of FAQs with their own controls, form if it is one editor.

- **Header:** the title is "Manage FAQs" with today's description.
- **Records:** each FAQ is a record with its own controls, so cards in a `bare` section are allowed (page rule: "cards for records with their own controls").
- **Buttons:** one filled primary per region; every other button `outline`.
- **Confirmations:** shared `AlertDialog`, never `window.confirm`.
- **Failures:** a failed save shows `AlertBanner` danger with `failureMessage` words and keeps what was typed.
- **Fields:** `Input` and `Textarea`.
- **Access and redirect:** unchanged.

## Delivery

| PR | Branch | Scope |
|---|---|---|
| 1 | `page-kit/b10-1-help-dialog` | §1 |
| 2 | `page-kit/b10-2-help-center` | §2 |
| 3 | `page-kit/b10-3-help-manage` | §3 |

PRs 2 and 3 are independent of PR 1 and touch disjoint files, apart from the baseline, so they are stacked or merged in order. Each PR is photographed at 1440, 1280, 768 and 375 on the local sandbox, and adds `responsive-overflow` blocks where a page can be reached by a seeded persona.

## Left to the builder

- File names.
- How the shell decides "no community" for the Help button.
- The Manage FAQs template.
- Test structure.
