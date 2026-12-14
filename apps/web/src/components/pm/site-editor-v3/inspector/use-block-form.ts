'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useAutosave, stableStringify, type UseAutosaveResult } from '../useAutosave';
import { useAutosaveReporter } from './autosave-status';

export interface UseBlockFormOptions<TDraft> {
  /** Raw stored content for this section, straight from the blocks query. */
  content: unknown;
  /**
   * Tolerant parse: raw stored content -> editable draft. Must not throw and
   * must handle content that fails the block's schema — a PM whose block went
   * invalid needs the form to open so they can fix it.
   */
  toDraft: (content: unknown) => TDraft;
  /**
   * Draft -> the exact object to persist, or `null` when the draft is not yet
   * valid enough to save (e.g. a required field is empty).
   *
   * This is where empty strings must be dropped rather than sent. `''` is a
   * real value to `stableStringify`, so `{body: ''}` and `{}` are different
   * keys — emptying and retyping a field would write twice, and `''` fails
   * `z.string().min(1)` at publish anyway.
   */
  toCanonical: (draft: TDraft) => unknown | null;
  /** Persist. Rejections drive `useAutosave`'s retry/backoff, so let them throw. */
  save: (content: unknown) => Promise<void>;
}

/**
 * Content keys the FORMS do not own, carried across every form save.
 *
 * Two facts make this necessary, and neither is local to any one form:
 *
 *  1. The PATCH route REPLACES a block's content outright — `blocks/route.ts`
 *     writes `content: parse.data` with no server-side merge.
 *  2. Seven of the ten inspector forms build their canonical payload as a fresh
 *     object literal (`TextForm`, `ImageForm`, `FaqForm`, `ContactForm`,
 *     `AmenitiesForm`, `PaymentsForm`, `GalleryForm`). Anything they do not
 *     re-emit is therefore destroyed by the next edit. `SorEmptyTextForm` is the
 *     lone survivor, and only because it happens to spread `...draft.rest`.
 *
 * So a key set OUTSIDE the forms needs a home, and this is it. `hidden` is set
 * by the section list's eye toggle; without this, hiding a section and later
 * fixing a typo in it silently republishes the section — via a debounced
 * autosave the PM never confirmed, with no toast and nothing left to notice,
 * because `hiddenSchema` is `z.literal(true)` and absence IS "visible".
 *
 * Deliberately a NAMED LIST rather than a single `hidden` special case. The
 * hazard is structural — it belongs to "content is replaced wholesale", not to
 * this one flag — so the next editor-managed key needs an obvious home rather
 * than a second ad-hoc rescue. It is a list of one today.
 *
 * Values are carried through VERBATIM. Carrying through is this mechanism's
 * whole contract; quietly rewriting a value the PM did not touch is the bug
 * class being fixed here, not the remedy for it.
 */
const PRESERVED_CONTENT_KEYS = ['hidden'] as const;

function preservedKeysOf(content: unknown): Record<string, unknown> {
  if (typeof content !== 'object' || content === null) return {};
  const source = content as Record<string, unknown>;
  const kept: Record<string, unknown> = {};
  for (const key of PRESERVED_CONTENT_KEYS) {
    if (source[key] !== undefined) kept[key] = source[key];
  }
  return kept;
}

/**
 * Splice the preserved keys back into a canonical projection.
 *
 * `null` passes straight through: `toCanonical` returns it to mean "not valid
 * enough to save yet", and turning that into an object would make an incomplete
 * block saveable. A key the projection already carries wins — a form that
 * genuinely round-trips one owns it.
 */
function withPreservedKeys(
  canonical: unknown | null,
  preserved: Record<string, unknown>,
): unknown | null {
  if (canonical === null || typeof canonical !== 'object' || Array.isArray(canonical)) {
    return canonical;
  }
  const projected = canonical as Record<string, unknown>;
  let next: Record<string, unknown> | null = null;
  for (const [key, value] of Object.entries(preserved)) {
    if (projected[key] !== undefined) continue;
    next ??= { ...projected };
    next[key] = value;
  }
  return next ?? canonical;
}

export interface UseBlockFormResult<TDraft> {
  draft: TDraft;
  setDraft: (next: TDraft | ((prev: TDraft) => TDraft)) => void;
  autosave: UseAutosaveResult;
  /** True when the draft cannot be persisted yet. Drives inline validation. */
  isIncomplete: boolean;
}

/**
 * The shared plumbing behind every per-block inspector form: a local draft, a
 * debounced write, and the reconciliation rules that keep the two honest.
 *
 * One hook rather than the same forty lines in five forms — the interesting
 * parts here are subtle enough that five copies would drift.
 *
 * ## Resync, and the echo problem
 *
 * `useState(props.content)` never resyncs, so the draft has to be reconciled
 * against incoming content explicitly. The naive version compares object
 * identity and clobbers the PM mid-keystroke on every refetch. The version
 * below compares CONTENT, the same instinct as `UrgentNoticeForm`.
 *
 * But content comparison alone is not enough under autosave, because the
 * refetch that follows a save returns *exactly what we just wrote*. By content
 * that reads as an incoming change, and adopting it would overwrite the draft
 * with a version up to one debounce window stale. So the last value handed to
 * `save` is remembered, and content matching it is recognised as our own echo
 * and adopted as the baseline without touching the draft.
 *
 * Content that matches neither the baseline nor our echo is genuinely foreign —
 * a discard, a revert, another tab. It is adopted only when the draft is clean.
 * When the PM has unsaved edits their text wins and last-writer-wins settles
 * it. That is a deliberate limitation of this phase, not conflict resolution;
 * it is pinned by a test so a future change to it is a decision, not a drift.
 */
export function useBlockForm<TDraft>({
  content,
  toDraft,
  toCanonical,
  save,
}: UseBlockFormOptions<TDraft>): UseBlockFormResult<TDraft> {
  const [draft, setDraft] = useState<TDraft>(() => toDraft(content));
  // The server content this draft is reconciled against — the CONTENT, not
  // just its key, because "has the PM edited anything" is answered by
  // re-projecting it (see the comparison below).
  const [synced, setSynced] = useState<{ content: unknown; key: string }>(() => ({
    content,
    key: stableStringify(content),
  }));

  // What we last handed to `save` — used to recognise our own echo.
  const lastSentKeyRef = useRef<string | null>(null);

  // Set during render when foreign content is adopted; consumed by the effect
  // below, which reseats the autosave baseline so the adoption is not mistaken
  // for a PM edit.
  const adoptedRef = useRef(false);

  // Latest callbacks, read at fire time. `toCanonical`/`toDraft`/`save` are
  // typically inline arrows and change identity every render; capturing them
  // in the effects below would re-arm on every keystroke.
  const toDraftRef = useRef(toDraft);
  toDraftRef.current = toDraft;
  const toCanonicalRef = useRef(toCanonical);
  toCanonicalRef.current = toCanonical;
  const saveRef = useRef(save);
  saveRef.current = save;

  // Both `canonical` and the baseline below are projected through the SAME
  // preserved keys, so they cancel out of the dirty comparison. Applying it to
  // `canonical` alone would make every hidden block compare unequal to its own
  // baseline — permanently "dirty", so a discard or another tab's edit would
  // never be adopted.
  const preserved = useMemo(() => preservedKeysOf(content), [content]);
  const canonical = useMemo(
    () => withPreservedKeys(toCanonical(draft), preserved),
    [draft, toCanonical, preserved],
  );

  // Reconcile during render rather than in an effect: an effect runs after
  // paint, which would show the PM one frame of content we are about to
  // replace. React re-runs this component immediately with the new state.
  const incomingKey = stableStringify(content);
  if (incomingKey !== synced.key) {
    const isEcho = incomingKey === lastSentKeyRef.current;

    // Projection vs projection, NOT projection vs raw stored content.
    //
    // Comparing `canonical` against the stored content directly only agrees
    // when toDraft -> toCanonical round-trips exactly, and it deliberately
    // does not everywhere: `HeroForm` migrates a legacy `heroImagePath` into
    // `photos`, and any form that omits a default (a stored
    // `variant: 'standard'`) drops it. Those blocks read as permanently dirty
    // and would never adopt a foreign change.
    const baselineDraft = toDraftRef.current(synced.content);
    const baselineCanonical = withPreservedKeys(
      toCanonicalRef.current(baselineDraft),
      preserved,
    );
    const isClean =
      canonical === null || baselineCanonical === null
        ? // One side is unsaveable, and `stableStringify(null)` is 'null' on
          // both — so comparing projections here would call a PM who just
          // cleared a required field "clean" against a stored block that is
          // also incomplete, and clobber their draft. Fall back to comparing
          // the drafts themselves: conservative, and still adopts when the
          // draft is genuinely untouched.
          stableStringify(draft) === stableStringify(baselineDraft)
        : stableStringify(canonical) === stableStringify(baselineCanonical);

    // Advance the baseline unconditionally, so a foreign change arriving while
    // the PM has unsaved edits is recorded as seen rather than re-evaluated on
    // every subsequent render.
    setSynced({ content, key: incomingKey });
    if (!isEcho && isClean) {
      setDraft(toDraftRef.current(content));
      // Adopting is not an edit. Without this the changed `canonical` arms the
      // debounce and writes the adopted content back one window later — a
      // write, and a publish-diff entry, that no PM action caused. Deferred to
      // an effect because `markClean` cannot be called during render.
      adoptedRef.current = true;
    }
  }

  const persist = useCallback(async (value: unknown) => {
    if (value === null) return;
    lastSentKeyRef.current = stableStringify(value);
    await saveRef.current(value);
  }, []);

  const autosave = useAutosave(canonical, persist, {
    enabled: canonical !== null,
    /*
     * The form is already gone, so the status line cannot carry this and the
     * retry is gated on being mounted. A toast outlives the tree and is the
     * only surface left.
     *
     * Reachable on more paths than the page switch that motivated it, and all
     * of them look identical from here — the hook knows a flush failed, not
     * why the form went away:
     *
     *  - a page switch after a focus refetch discovers a co-manager removed
     *    the page being edited (selection repair remounts the subtree);
     *  - deleting the section you were editing with an edit still pending;
     *  - crossing the 768/1280px breakpoints, which swaps the inspector
     *    between its sheet and column presentations;
     *  - an aborted request on route change.
     *
     * Which is why the copy names the SECTION rather than the page, and why it
     * does not concatenate `error.message`: on the middle two paths the server
     * text ("Page not found for this community") describes a state the PM did
     * not cause and cannot act on. `.claude/rules/design.md` asks for what
     * happened plus what to do, and "open it again and re-apply" is the one
     * instruction that is true on every path above.
     */
    onUnmountedError: () =>
      toast.error(
        "We couldn't save your last change to that section. Open it again and re-apply the edit.",
      ),
  });

  // Consume the adoption flag. Runs after the render that adopted, and after
  // the debounce effect has armed — which is fine, because `markClean` cancels
  // that debounce and `runSave` re-checks the baseline at fire time anyway.
  const { markClean } = autosave;
  useEffect(() => {
    if (!adoptedRef.current) return;
    adoptedRef.current = false;
    markClean(canonical);
  }, [markClean, canonical]);

  // Report save state to the top bar's StatusLine, and hand the slot back on
  // unmount so closing a panel mid-save does not strand a spinner.
  const { report, release } = useAutosaveReporter();
  const { status, lastSavedAt, error, retry, flush } = autosave;
  useEffect(() => {
    report({ status, lastSavedAt, error, onRetry: retry });
  }, [report, status, lastSavedAt, error, retry]);

  // Flush on unmount.
  //
  // `EditorShell` unmounts the whole editor when the viewport crosses 1024px,
  // and crossing 1280px swaps the docked column for the overlay sheet — both
  // would otherwise drop whatever was inside the debounce window. Kept in a ref
  // so this effect runs exactly once, on real unmount, rather than re-arming
  // whenever `flush` changes identity.
  const flushRef = useRef(flush);
  flushRef.current = flush;
  const releaseRef = useRef(release);
  releaseRef.current = release;
  useEffect(
    () => () => {
      void flushRef.current();
      releaseRef.current();
    },
    [],
  );

  return { draft, setDraft, autosave, isIncomplete: canonical === null };
}
