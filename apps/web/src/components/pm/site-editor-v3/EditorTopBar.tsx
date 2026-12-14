'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  ChevronDown,
  ChevronLeft,
  CircleHelp,
  Eye,
  LayoutTemplate,
  Monitor,
  Plus,
  Settings,
  Smartphone,
  Tablet,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import type { SitePageSummary } from '@/hooks/use-site-pages';
import { HELP_DRAWER_ID } from './help/drawer-id';
import type { EditorMode } from './settings/settings-tabs';

/**
 * The v4 "Editing page" picker's inputs.
 *
 * Every field is required, for the reason `canOpenPublish` is below: an absent
 * handler yields a picker that opens and whose rows do nothing. `pages` is `[]`
 * while the pages read is in flight or has failed, and the picker then offers
 * only "Add or manage pages".
 */
export interface EditorTopBarPageProps {
  pages: readonly SitePageSummary[];
  selectedPageId: number | null;
  onSelectPage: (pageId: number) => void;
  /** Opens Pages & design on its Pages tab. */
  onManagePages: () => void;
  /**
   * Draft changes waiting to publish, shown as a count on the button. The count
   * is display only — whether the sheet OPENS is still `canOpenPublish`, which
   * also covers the diff-failed case where the count is 0.
   */
  changeCount: number;
  /** v4 device preview: the width the canvas renders the page at. */
  device: PreviewDevice;
  onDeviceChange: (device: PreviewDevice) => void;
}

export type PreviewDevice = 'desktop' | 'tablet' | 'phone';

/**
 * Advanced mode's two areas (v4 builder, Phase 5): the page being built, and
 * Pages & design (the site-wide settings that save at once are on the website
 * overview). The design also drew a Documents view; the records live on
 * the website overview instead (the top bar links there), so there is no third.
 */
export type EditorView = 'website' | 'settings';

const VIEWS: readonly { id: EditorView; label: string; icon: LucideIcon }[] = [
  { id: 'website', label: 'Page', icon: LayoutTemplate },
  { id: 'settings', label: 'Pages & design', icon: Settings },
];

/** The top bar's heading, which takes focus when a control that held it goes away. */
export const EDITOR_HEADING_ID = 'site-editor-heading';

const MODES: readonly { id: EditorMode; label: string }[] = [
  { id: 'simple', label: 'Simple' },
  { id: 'advanced', label: 'Advanced' },
];

const DEVICES: readonly { id: PreviewDevice; label: string; icon: LucideIcon }[] = [
  { id: 'desktop', label: 'Preview on a computer', icon: Monitor },
  { id: 'tablet', label: 'Preview on a tablet', icon: Tablet },
  { id: 'phone', label: 'Preview on a phone', icon: Smartphone },
];

export interface EditorTopBarProps extends EditorTopBarPageProps {
  /** For the "← Website" link back to the website overview. */
  communityId: number;
  communityName: string;
  /**
   * Simple or Advanced. Required, both halves, for the reason the handlers
   * below are: a switch without its handler renders and does nothing.
   */
  mode: EditorMode;
  onModeChange: (mode: EditorMode) => void;
  /**
   * The site page currently being edited (Phase 11b-3).
   *
   * Optional because it is genuinely absent while the pages read is in flight
   * or has failed — not because a caller may skip it. `EditorRoot` always
   * passes `selectedPage?.name`.
   *
   * Load-bearing since the editor became multi-page: every other surface that
   * names what you are editing (the canvas, the preview, the Pages panel) is
   * either scrolled away or in Site settings, so without it there was nothing
   * on screen at all distinguishing page B from the home page — while every
   * write went to page B.
   */
  pageName?: string;
  /** Rendered on the right, before the actions — the save status line (Phase 3). */
  status?: React.ReactNode;
  /** The Florida requirements pill (v4 Phase 2), rendered before `status`. */
  requirements?: React.ReactNode;
  /**
   * The missing-records link to the website home (combined plan Task 28),
   * rendered first on the right. It renders nothing when no record is missing.
   */
  records?: React.ReactNode;
  /**
   * Required, for the same reason `canOpenPublish` and `canPreview` below are.
   *
   * These are the other half of each button. A missing `can*` prop yields a
   * button disabled for everyone; a missing handler yields one ENABLED and
   * inert, which is strictly worse — it invites the click and swallows it. Both
   * have exactly one production caller, so requiring them costs nothing and
   * removes the shape that shipped 11b-1's dead publish button.
   */
  onPreview: () => void;
  onPublish: () => void;
  /** The Help drawer's state (v4 Phase 3); this bar's Help button toggles it. */
  helpOpen: boolean;
  onHelpToggle: () => void;
  /**
   * Whether Publish opens the review sheet. Required and undefaulted on
   * purpose: this prop shipped optional with a `= 0` default (as `changeCount`)
   * and `EditorRoot` never passed it, so the button was disabled for every PM
   * in production while the shell's own tests — which pass it explicitly —
   * stayed green. A required prop makes forgetting it a compile error.
   *
   * True when there is something to publish, and also when the change model
   * failed to load: the sheet is the only surface that can explain that failure
   * and offer a retry, so a load error must not lock the PM out of it.
   */
  canOpenPublish: boolean;
  /**
   * Whether Preview can render a truthful page.
   *
   * Required and undefaulted for the same reason `canOpenPublish` is.
   *
   * False whenever the dialog would not render, which is TWO states, not one:
   *
   *  - both page reads failed — the dialog is page-scoped, and with no page id
   *    `blocksForPage` returns every page's sections, so the preview would show
   *    a site that exists at no URL while claiming to be "what visitors see
   *    once you publish";
   *  - the canvas context is null — the community row could not be read, and
   *    the dialog is gated on it having a theme to render with.
   *
   * It must track EVERY conjunct of that render gate. It first shipped tracking
   * only the page-read one, which left the button live and inert in the
   * canvas-context state — precisely the "enabled and swallows the click" shape
   * the paragraph below rules out.
   *
   * Disabled with a title rather than hidden, matching Publish — and rather
   * than left enabled over a gated dialog, which would give the PM a button
   * that visibly does nothing.
   */
  canPreview: boolean;
  /**
   * Why Preview is unavailable, in the parent's words.
   *
   * Required alongside `canPreview` rather than hard-coded here, because only
   * the parent knows WHICH conjunct of the render gate is false. A single
   * sentence baked into this file blamed the pages read on a screen where the
   * pages had loaded and the community row had not — advice to retry something
   * that did not fail. Whoever widens the condition must widen the reason.
   */
  previewDisabledReason: string;
  /**
   * Focus destination when the parent hands focus back — see `EditorRoot`'s
   * preview-gate effect, which takes focus to a failure banner and must return
   * it once the banner goes away.
   *
   * Required, for the same reason as `previewDisabledReason` above: the return
   * leg is `queueMicrotask(() => previewButtonRef.current?.focus())`, and
   * `.current` on a ref that was never attached is null. Optional, the prop
   * could be dropped at either seam and the effect would silently no-op —
   * landing the PM on `<body>` at the top of a document whose main surface has
   * just been replaced, which is the exact state that effect exists to prevent.
   * A missing prop must fail typecheck, not fail quietly on a keyboard.
   */
  previewButtonRef: React.Ref<HTMLButtonElement>;
  /**
   * Which area is showing. Required, both halves, for the reason the handlers
   * above are: a switch without its handler renders and does nothing.
   */
  view: EditorView;
  onViewChange: (view: EditorView) => void;
}

/**
 * The editor's own top bar.
 *
 * This route has no app shell, so this bar carries the page identity the
 * breadcrumb trail would otherwise provide, and the way back to the website
 * overview. It is the only `<h1>` on the route.
 *
 * Simple mode shows only what Simple needs: no area switch, page picker or
 * Preview (its preview is on the page). Below 1024px only Simple exists, so the
 * mode switch is hidden there too.
 *
 * Publish is disabled with an explanatory title rather than hidden when there
 * is nothing to publish — a button that vanishes is harder to find again than
 * one that explains itself.
 */
export function EditorTopBar({
  communityId,
  communityName,
  mode,
  onModeChange,
  pageName,
  status,
  requirements,
  records,
  onPreview,
  onPublish,
  canOpenPublish,
  canPreview,
  previewDisabledReason,
  previewButtonRef,
  pages,
  selectedPageId,
  onSelectPage,
  onManagePages,
  changeCount,
  device,
  onDeviceChange,
  view,
  onViewChange,
  helpOpen,
  onHelpToggle,
}: EditorTopBarProps) {
  const advanced = mode === 'advanced';
  return (
    <div className="flex h-[60px] shrink-0 items-center gap-2 border-b border-edge bg-surface-card px-2 md:gap-2.5 md:px-3 xl:gap-3">
      {/* The editor has no breadcrumb trail, so the way back is its first control. In Advanced its word shows from 1280px; below that the bar has no room. */}
      <Link
        href={`/pm/website?communityId=${communityId}`}
        aria-label="Back to Website"
        className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-[var(--radius-md)] pl-1.5 pr-2.5 text-sm font-medium text-content hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus md:h-9"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        <span className={advanced ? 'hidden xl:inline' : 'hidden sm:inline'}>Website</span>
      </Link>

      <span aria-hidden="true" className="h-7 w-px shrink-0 bg-edge" />

      {/*
       * The one block that gives way when the bar is full: the community name
       * truncates. `min-w-20` keeps the page's own heading readable; without it
       * the block shrank to nothing at 1280px.
       */}
      <div className="flex min-w-20 flex-col">
        <p className="whitespace-nowrap text-xs text-content-secondary">Edit website</p>
        {/* Focusable by script only: where focus goes after the phone gate's "Switch to Simple". */}
        <h1
          id={EDITOR_HEADING_ID}
          tabIndex={-1}
          title={communityName}
          className="min-w-0 truncate font-display text-lg font-medium leading-snug text-content focus:outline-none"
        >
          {communityName}
        </h1>
      </div>

      {/*
       * Toggle buttons with `aria-pressed`, like the preview sizes below: two
       * modes of one screen, not places and not a tab set (Advanced holds its
       * own area switch, and tablists must not nest). From 1024px only: below it
       * has room for Simple alone.
       */}
      <div
        role="group"
        aria-label="Editing mode"
        className="hidden shrink-0 gap-0.5 rounded-[var(--radius-md)] bg-surface-muted p-0.5 lg:flex"
      >
        {MODES.map(({ id, label }) => {
          const active = id === mode;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              data-testid={`editor-mode-${id}`}
              onClick={() => {
                if (!active) onModeChange(id);
              }}
              className={cn(
                'flex h-9 items-center rounded-[var(--radius-sm)] px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
                active
                  ? 'bg-surface-card text-content shadow-sm'
                  : 'text-content-secondary hover:text-content',
              )}
            >
              {label}
            </button>
          );
        })}
      </div>

      {advanced ? (
        <>
          <span aria-hidden="true" className="h-7 w-px shrink-0 bg-edge" />
          {/*
           * Buttons with `aria-current`, the design's own markup: the two areas
           * are places, not a tab set. Labels hide below 1536px (icon plus
           * accessible name only): at 1280 they pushed Publish past the edge
           * once the records chip, requirements pill and save stamp showed.
           */}
          <nav aria-label="Website areas" className="shrink-0">
            <div className="flex gap-0.5 rounded-[var(--radius-md)] bg-surface-muted p-0.5">
              {VIEWS.map(({ id, label, icon: Icon }) => {
                const active = id === view;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    aria-label={label}
                    title={label}
                    data-testid={`editor-view-${id}`}
                    onClick={() => {
                      if (!active) onViewChange(id);
                    }}
                    className={cn(
                      'flex h-9 items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
                      active
                        ? 'bg-surface-card text-content shadow-sm'
                        : 'text-content-secondary hover:text-content',
                    )}
                  >
                    <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                    <span className="hidden 2xl:inline">{label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        </>
      ) : null}

      {/*
       * The page picker and preview widths describe the canvas, so they go with
       * it. Simple always edits the home page, so it has no picker.
       */}
      {view === 'website' || !advanced ? (
        <>
        {/*
         * Outside the `<h1>` on purpose: the heading is the route's identity and
         * must not change every time the PM switches page.
         */}
        {advanced ? (
          <PagePicker
            pageName={pageName}
            pages={pages}
            selectedPageId={selectedPageId}
            onSelectPage={onSelectPage}
            onManagePages={onManagePages}
          />
        ) : null}

        {/*
         * Toggle buttons, not a radiogroup: each is independently operable with
         * Tab and Enter, which a three-item control does not need arrow-key
         * roving for. `aria-pressed` carries which width is showing.
         *
         * From 1280px only. With the rail gone, Help and the missing-records
         * link joined this bar, and below 1280px there is no room for them and
         * these three without pushing Publish off the screen (measured with the
         * records chip, requirements pill and save stamp all showing). A window
         * that narrow already shows roughly what the tablet size would.
         */}
        <div
          role="group"
          aria-label="Preview size"
          className="hidden shrink-0 gap-0.5 rounded-[var(--radius-md)] bg-surface-muted p-0.5 xl:flex"
        >
          {DEVICES.map(({ id, label, icon: Icon }) => {
            const active = id === device;
            return (
              <button
                key={id}
                type="button"
                aria-label={label}
                title={label}
                aria-pressed={active}
                onClick={() => onDeviceChange(id)}
                className={cn(
                  'flex h-9 w-11 items-center justify-center rounded-[var(--radius-sm)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
                  active
                    ? 'bg-surface-card text-content shadow-sm'
                    : 'text-content-secondary hover:text-content',
                )}
              >
                <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            );
          })}
        </div>
        </>
      ) : null}

      {/*
       * Never shrinks. With `min-w-0` here this group was the one flexbox
       * squeezed — below its own content — while the community name kept its
       * full width, so at iPad widths Publish was laid out past the right edge
       * of the screen. The name block and the page picker (both truncating, each
       * with a floor) give way now. Each label in the bar appears only from the
       * width where it fits beside the others: measured 2026-12-13 at 1024–2560px
       * with the records chip, requirements pill, save stamp and a change count
       * all showing. Below 1024px Advanced does not fit (about 200px over at 768),
       * so EditorShell shows the gate there instead.
       */}
      <div className="ml-auto flex shrink-0 items-center gap-2 xl:gap-2.5">
        {records}
        {requirements}
        {status}
        <Button
          variant="ghost"
          onClick={onHelpToggle}
          aria-expanded={helpOpen}
          aria-controls={helpOpen ? HELP_DRAWER_ID : undefined}
          aria-label="Help"
          // The editor's only way into Help now that the rail is gone, so it
          // shows at every width: an icon below 1536px, where the bar is full,
          // and named from there.
          className="min-w-11 px-3 md:min-w-0"
        >
          <CircleHelp className="h-4 w-4" aria-hidden="true" />
          <span className="hidden 2xl:inline">Help</span>
        </Button>
        {/* Simple shows its preview on the page, so the dialog would only repeat it. */}
        {advanced ? (
          <Button
            ref={previewButtonRef}
            variant="outline"
            onClick={onPreview}
            disabled={!canPreview}
            title={canPreview ? 'Preview' : previewDisabledReason}
            // Icon-only below 1536px, as Help is, so Publish stays on screen; the
            // name is constant so the button never loses it.
            aria-label="Preview"
            className="px-3 2xl:px-4"
          >
            <Eye className="h-4 w-4" aria-hidden="true" />
            <span className="hidden 2xl:inline">Preview</span>
          </Button>
        ) : null}
        <Button
          onClick={onPublish}
          disabled={!canOpenPublish}
          title={canOpenPublish ? undefined : 'Nothing to publish yet'}
          // The badge is a bare number; the name says what it counts.
          aria-label={
            changeCount > 0
              ? `Publish ${changeCount} ${changeCount === 1 ? 'change' : 'changes'}`
              : undefined
          }
        >
          Publish
          {changeCount > 0 ? (
            <span
              aria-hidden="true"
              data-testid="publish-change-count"
              className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-white/20 px-1.5 text-xs"
            >
              {changeCount}
            </span>
          ) : null}
        </Button>
      </div>
    </div>
  );
}

type PagePickerProps = Pick<
  EditorTopBarProps,
  'pageName' | 'pages' | 'selectedPageId' | 'onSelectPage' | 'onManagePages'
>;

/**
 * "Editing page ▾" — switch page without opening Site settings.
 *
 * The app's Popover (Radix) supplies Escape, outside-click dismissal, focus
 * return to the trigger and the trigger's `aria-expanded`; this file supplies
 * only the list. Unpublished pages carry "Not published" — the one fact the PM
 * needs before choosing a page visitors cannot see yet.
 */
function PagePicker({
  pageName,
  pages,
  selectedPageId,
  onSelectPage,
  onManagePages,
}: PagePickerProps) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          // Shrinks (the page name truncates) but never below what keeps
          // "Editing page" on one line: squeezed further, it wrapped onto two
          // lines and spilled out of the button's 44px.
          className="flex h-11 min-w-32 items-center gap-2.5 rounded-[var(--radius-md)] border border-edge bg-surface-card px-3 text-left hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="whitespace-nowrap text-xs text-content-tertiary">Editing page</span>
            <span
              className="max-w-[9rem] truncate text-sm font-semibold text-content xl:max-w-[16rem]"
              data-testid="editing-page-name"
            >
              {pageName ?? 'Loading pages…'}
            </span>
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-content-tertiary" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label="Choose a page to edit" className="w-[260px] p-1.5">
        <ul aria-label="Pages" className="flex flex-col">
          {pages.map((page) => {
            const isCurrent = page.id === selectedPageId;
            return (
              <li key={page.id}>
                <button
                  type="button"
                  aria-current={isCurrent ? 'page' : undefined}
                  onClick={() => {
                    if (!isCurrent) onSelectPage(page.id);
                    setOpen(false);
                  }}
                  className={cn(
                    'flex min-h-11 w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 text-left text-sm font-medium text-content hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
                    isCurrent && 'bg-surface-muted',
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{page.name}</span>
                  {page.isDraft ? (
                    <span className="shrink-0 rounded-full bg-status-warning-bg px-2 py-0.5 text-xs font-semibold text-status-warning">
                      Not published
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
        <div aria-hidden="true" className="my-1.5 h-px bg-edge-subtle" />
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onManagePages();
          }}
          className="flex min-h-11 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 text-sm font-medium text-content-link hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add or manage pages
        </button>
      </PopoverContent>
    </Popover>
  );
}
