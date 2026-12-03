'use client';

/**
 * SignatureCapture — Modal for capturing signatures or initials.
 *
 * Three tabs: Type (the signer's name, drawn in the shipped signature face), Draw
 * (signature_pad canvas) and Upload (file input). Type comes first when the name is
 * known, so adopting a signature is the field tap and Confirm.
 * On mobile (<768px) renders as a bottom sheet instead of a centered modal. On a
 * short window (`short:`, a phone on its side or a zoomed page) the chrome tightens
 * and the pad shrinks, so the pad, Undo and Clear stay on screen with Confirm.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import SignaturePad from 'signature_pad';
import { Button } from '@/components/ui/button';
import { Undo2, Trash2, Pencil, Type, Upload } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  SIGNATURE_ACCEPTED_TYPES,
  SignatureImageError,
  canvasToSignaturePng,
  imageFileToSignaturePng,
  initialsFromName,
  renderTypedSignature,
} from '@/lib/esign/signature-image';
import {
  SIGNATURE_FONT_FAMILY,
  SIGNATURE_FONT_STYLE,
  loadSignatureFont,
} from '@/lib/esign/signature-font';

export interface SignatureCaptureProps {
  mode: 'signature' | 'initials';
  /** Prefills the Type tab: the signer's name, or their initials. */
  defaultText?: string;
  /** True when this replaces a signature the signer already placed. */
  isChange?: boolean;
  /**
   * The document also asks for initials and none are adopted yet: the Type tab
   * shows initials made from the typed name too, and Confirm adopts both.
   */
  adoptInitials?: boolean;
  /** `initials` is set only when initials were adopted along with the signature. */
  onCapture: (dataUrl: string, initials?: string) => void;
  onCancel: () => void;
  /** Runs when the dialog closes, so the page can put focus back on the field. */
  onCloseAutoFocus?: (event: Event) => void;
}

type TabId = 'draw' | 'type' | 'upload';

const TABS: { id: TabId; label: string; icon: typeof Pencil }[] = [
  { id: 'type', label: 'Type', icon: Type },
  { id: 'draw', label: 'Draw', icon: Pencil },
  { id: 'upload', label: 'Upload', icon: Upload },
];

function typed(text: string): string {
  return renderTypedSignature(text, SIGNATURE_FONT_FAMILY, SIGNATURE_FONT_STYLE);
}

export function SignatureCapture({
  mode,
  defaultText = '',
  isChange = false,
  adoptInitials = false,
  onCapture,
  onCancel,
  onCloseAutoFocus,
}: SignatureCaptureProps) {
  // A known name opens on Type, already filled in.
  const [activeTab, setActiveTab] = useState<TabId>(defaultText.trim() ? 'type' : 'draw');
  const [typedText, setTypedText] = useState(defaultText);
  // The face is drawn on a canvas, which does not wait for a web font.
  const [fontReady, setFontReady] = useState(false);
  const [uploadPreview, setUploadPreview] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [hasInk, setHasInk] = useState(false);

  // The canvas is held in state, not a ref: the dialog renders it after the
  // first effect pass, so the pad must be built when the element actually exists.
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);
  const padRef = useRef<SignaturePad | null>(null);
  // Strokes survive a trip to another tab and back.
  const strokesRef = useRef<ReturnType<SignaturePad['toData']>>([]);

  const title = `${isChange ? 'Change' : 'Add'} ${mode === 'signature' ? 'signature' : 'initials'}`;

  // ------- Draw tab -------
  useEffect(() => {
    if (!canvasEl) return;

    const pad = new SignaturePad(canvasEl, {
      backgroundColor: 'rgba(0, 0, 0, 0)', // design-tokens:exempt — signature-pad canvas ink colors; the stored image is transparent
      penColor: 'rgb(0, 0, 0)', // design-tokens:exempt — signature-pad canvas ink colors
    });
    padRef.current = pad;

    const sync = () => setHasInk(!pad.isEmpty());

    const fit = () => {
      const rect = canvasEl.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      const strokes = pad.toData();
      canvasEl.width = Math.round(rect.width * ratio);
      canvasEl.height = Math.round(rect.height * ratio);
      canvasEl.getContext('2d')?.scale(ratio, ratio);
      pad.clear();
      pad.fromData(strokes);
      sync();
    };

    fit();
    if (strokesRef.current.length > 0) pad.fromData(strokesRef.current);
    sync();

    pad.addEventListener('endStroke', sync);
    window.addEventListener('resize', fit);
    window.addEventListener('orientationchange', fit);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    observer?.observe(canvasEl);

    return () => {
      strokesRef.current = pad.toData();
      pad.off();
      window.removeEventListener('resize', fit);
      window.removeEventListener('orientationchange', fit);
      observer?.disconnect();
      padRef.current = null;
    };
  }, [canvasEl]);

  const handleClear = useCallback(() => {
    const pad = padRef.current;
    if (!pad) return;
    pad.clear();
    strokesRef.current = [];
    setHasInk(false);
  }, []);

  const handleUndo = useCallback(() => {
    const pad = padRef.current;
    if (!pad) return;
    const data = pad.toData();
    data.pop();
    pad.fromData(data);
    setHasInk(!pad.isEmpty());
  }, []);

  // ------- Upload tab -------
  const handleFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      setUploadError(null);
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        setUploadPreview(await imageFileToSignaturePng(file));
      } catch (err) {
        setUploadPreview(null);
        setUploadError(
          err instanceof SignatureImageError
            ? err.message
            : 'We could not read that image. Try another file, or draw or type your signature.',
        );
      }
    },
    [],
  );

  // ------- Type tab: the preview is the exact image that gets stored -------
  useEffect(() => {
    let live = true;
    void loadSignatureFont().then(() => {
      if (live) setFontReady(true);
    });
    return () => {
      live = false;
    };
  }, []);

  const typedImage = useMemo(() => {
    if (!fontReady || !typedText.trim()) return null;
    try {
      return typed(typedText);
    } catch {
      return null;
    }
  }, [typedText, fontReady]);

  const typedInitials = adoptInitials && mode === 'signature' ? initialsFromName(typedText) : '';
  const initialsImage = useMemo(() => {
    if (!fontReady || !typedInitials) return null;
    try {
      return typed(typedInitials);
    } catch {
      return null;
    }
  }, [typedInitials, fontReady]);

  // ------- Submit -------
  const handleConfirm = useCallback(() => {
    setConfirmError(null);
    try {
      if (activeTab === 'draw') {
        if (!canvasEl || !hasInk) return;
        onCapture(canvasToSignaturePng(canvasEl));
      } else if (activeTab === 'type') {
        if (!typedText.trim() || !fontReady) return;
        const signature = typedImage ?? typed(typedText);
        if (typedInitials) onCapture(signature, initialsImage ?? typed(typedInitials));
        else onCapture(signature);
      } else if (uploadPreview) {
        onCapture(uploadPreview);
      }
    } catch (err) {
      setConfirmError(
        err instanceof SignatureImageError
          ? err.message
          : 'We could not save that signature. Try again, or type it instead.',
      );
    }
  }, [activeTab, canvasEl, hasInk, typedText, typedImage, typedInitials, initialsImage, fontReady, uploadPreview, onCapture]);

  const isConfirmDisabled =
    (activeTab === 'draw' && !hasInk) ||
    (activeTab === 'type' && (!typedText.trim() || !fontReady)) ||
    (activeTab === 'upload' && !uploadPreview);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onCancel(); }}>
      {/*
       * Override DialogContent defaults:
       * - Remove default padding/gap (p-0, gap-0) — inner layout owns spacing
       * - Remove default centering transform on mobile — align to bottom instead
       * - Mobile: full-width, 85dvh, rounded top only, slide from bottom
       * - Desktop (md+): centered modal, max-w-lg, full rounding, as tall as the window allows
       * - short: (a window under 32rem tall) the header, tabs, panel and footer
       *   tighten so the pad and Confirm both fit; below md the sheet also takes
       *   the window (from md, `md:h-auto` wins and the modal hugs its content)
       */}
      <DialogContent
        onCloseAutoFocus={onCloseAutoFocus}
        className={cn(
          // Reset shadcn defaults
          'p-0 gap-0',
          // Layout
          'flex flex-col overflow-hidden',
          // Mobile: bottom sheet
          'top-auto bottom-0 left-0 right-0 translate-x-0 translate-y-0',
          // `max-w-none` is load-bearing: DialogContent's base sets
          // `max-w-[calc(100vw-2rem)]`, which beats this `w-full`, and with
          // `left-0` the 2rem lands entirely on the right — a "full-width"
          // sheet that stops 36px short of the edge. `sm:max-w-none` likewise
          // drops the base's 35rem from 640px, so a phone on its side still gets
          // an edge-to-edge sheet until `md:` makes it a modal.
          // The base caps the height at `100dvh-2rem`, and `sm:85dvh`; both are
          // replaced, because a `short:` class cannot beat an `sm:` one (it is
          // emitted first). On a tall window `h-[85dvh]` is below either cap.
          'w-full max-w-none h-[85dvh] short:h-[calc(100dvh-0.5rem)]',
          'max-h-[calc(100dvh-0.5rem)] sm:max-h-[calc(100dvh-0.5rem)] sm:max-w-none',
          'rounded-t-2xl rounded-b-none',
          // Desktop: centered modal
          'md:top-1/2 md:bottom-auto md:left-1/2 md:right-auto',
          'md:translate-x-[-50%] md:translate-y-[-50%]',
          'md:max-w-lg md:h-auto md:max-h-[calc(100dvh-1rem)]',
          'md:rounded-2xl',
        )}
      >
        {/* Header */}
        <DialogHeader className="flex-row items-center justify-between px-5 py-4 short:py-1 border-b space-y-0">
          <DialogTitle className="text-lg font-semibold text-content">
            {title}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Type, draw or upload your {mode === 'signature' ? 'signature' : 'initials'}, then choose Confirm.
          </DialogDescription>
        </DialogHeader>

        {/* Tabs — underline style matching original design */}
        <Tabs
          value={activeTab}
          onValueChange={(val) => setActiveTab(val as TabId)}
          className="flex flex-col flex-1 overflow-hidden"
        >
          <TabsList
            className={cn(
              // Override pill-style defaults with underline row
              'h-auto w-full rounded-none bg-transparent p-0',
              'border-b px-5',
              'justify-start gap-0',
            )}
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              return (
                <TabsTrigger
                  key={tab.id}
                  value={tab.id}
                  className={cn(
                    // Override shadcn trigger defaults
                    // short:py-1 only helps from md: below it the 44px touch floor holds the height.
                    'rounded-none bg-transparent shadow-none px-4 py-2.5 short:py-1 text-sm font-medium',
                    'border-b-2 -mb-px',
                    'text-content-tertiary hover:text-content-secondary',
                    'data-[state=active]:border-interactive data-[state=active]:text-content-link data-[state=active]:bg-transparent data-[state=active]:shadow-none',
                    'data-[state=inactive]:border-transparent',
                    'transition-colors duration-quick',
                  )}
                >
                  <Icon className="h-4 w-4 mr-1.5" aria-hidden="true" />
                  {tab.label}
                </TabsTrigger>
              );
            })}
          </TabsList>

          {/* Tab content panels */}
          <div className="flex-1 overflow-auto p-5 short:p-2">
            <TabsContent value="draw" className="mt-0">
              <div>
                {/* Above the pad, not below it: a finger on the pad cannot scroll, so controls under it could be out of reach. */}
                <div className="mb-2 flex items-center gap-2">
                  <p className="flex-1 text-sm text-content-secondary short:sr-only">
                    Not working for you? Choose the Type tab.
                  </p>
                  <Button size="sm" variant="ghost" onClick={handleUndo}>
                    <Undo2 className="h-4 w-4 mr-1" aria-hidden="true" />
                    Undo
                  </Button>
                  <Button size="sm" variant="ghost" onClick={handleClear}>
                    <Trash2 className="h-4 w-4 mr-1" aria-hidden="true" />
                    Clear
                  </Button>
                </div>
                <div className="border-2 border-dashed border-edge-strong rounded-md overflow-hidden bg-surface-card">
                  <canvas
                    ref={setCanvasEl}
                    aria-label="Signature drawing area. Draw with your finger or mouse. You can also type your signature on the Type tab."
                    className="h-48 w-full short:h-24"
                    style={{ touchAction: 'none' }}
                  />
                </div>
              </div>
            </TabsContent>

            <TabsContent value="type" className="mt-0">
              <div>
                <label htmlFor="signature-typed-text" className="mb-1 block text-sm font-medium text-content">
                  {mode === 'initials' ? 'Your initials' : 'Your full name'}
                </label>
                <input
                  id="signature-typed-text"
                  type="text"
                  value={typedText}
                  onChange={(e) => setTypedText(e.target.value)}
                  className="w-full border border-edge-control rounded-sm px-4 py-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                  maxLength={mode === 'initials' ? 5 : 100}
                />
                {typedImage && (
                  <div className="mt-4 short:mt-2 p-4 short:p-1 bg-surface-card border-2 border-dashed border-edge-strong rounded-md flex items-center justify-center min-h-20 short:min-h-0">
                    <img
                      src={typedImage}
                      alt={`Preview of your typed ${mode}`}
                      className="max-h-24 short:max-h-12 max-w-full object-contain"
                    />
                  </div>
                )}
                {initialsImage && (
                  <div className="mt-3 short:mt-2 flex items-center gap-3">
                    <div className="flex h-12 w-20 shrink-0 items-center justify-center rounded-md border-2 border-dashed border-edge-strong bg-surface-card p-1">
                      <img src={initialsImage} alt={`Preview of your initials, ${typedInitials}`} className="max-h-full max-w-full object-contain" />
                    </div>
                    <p className="text-sm text-content-secondary">
                      Confirm also adopts these initials. Then tap each initials box to place them.
                    </p>
                  </div>
                )}
              </div>
            </TabsContent>

            <TabsContent value="upload" className="mt-0">
              <div>
                <label className="flex flex-col items-center justify-center w-full h-40 border-2 border-dashed border-edge-strong rounded-md cursor-pointer hover:bg-surface-hover transition-colors duration-quick focus-within:ring-2 focus-within:ring-focus">
                  {uploadPreview ? (
                    <img
                      src={uploadPreview}
                      alt="Your uploaded signature"
                      className="max-h-32 max-w-full object-contain p-2"
                    />
                  ) : (
                    <div className="text-center">
                      <Upload className="h-8 w-8 mx-auto text-content-disabled mb-2" aria-hidden="true" />
                      <p className="text-sm text-content-tertiary">
                        Choose a picture of your {mode === 'signature' ? 'signature' : 'initials'}
                      </p>
                      <p className="text-sm text-content-tertiary mt-1">
                        PNG, JPG, GIF, BMP or WebP, up to 3 MB
                      </p>
                    </div>
                  )}
                  <input
                    type="file"
                    accept={SIGNATURE_ACCEPTED_TYPES.join(',')}
                    aria-label={`Upload a picture of your ${mode === 'signature' ? 'signature' : 'initials'}`}
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                </label>
                {uploadError && (
                  <p className="mt-2 text-sm text-status-danger" role="alert">{uploadError}</p>
                )}
              </div>
            </TabsContent>
          </div>
        </Tabs>

        {/* Footer */}
        {confirmError && (
          <p className="px-5 pb-2 text-sm text-status-danger" role="alert">{confirmError}</p>
        )}
        <div className="border-t px-5 py-4 short:py-1 flex gap-3">
          <Button
            variant="ghost"
            onClick={onCancel}
            className="flex-1"
          >
            Cancel
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={isConfirmDisabled}
            className="flex-1"
          >
            Confirm
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default SignatureCapture;
