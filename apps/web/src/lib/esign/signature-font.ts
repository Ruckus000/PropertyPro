import localFont from 'next/font/local';

/**
 * The face a typed signature is drawn in.
 *
 * It ships with the app, so a typed signature looks the same on every phone and
 * computer. It used to name `'Brush Script MT', 'Segoe Script', cursive`, which
 * only Windows and macOS have, so Android and Linux drew whatever their own
 * "cursive" happened to be.
 *
 * It is the vendored Fraunces italic (see `app/fonts/README.md`): no new file and
 * no build-time download. Latin only, so a letter outside it (Vietnamese, for
 * one) is drawn from the device's fallback, as text is everywhere else.
 *
 * `next/font/local` names the CSS family after this const, `signatureFace`, so it
 * cannot merge with the `fraunces` family the root and marketing layouts emit.
 * Not preloaded: only a signer who opens the Type tab needs it, and the drawing
 * waits for it (`loadSignatureFont`).
 */
const signatureFace = localFont({
  src: '../../app/fonts/fraunces-latin-var-italic.woff2',
  weight: '100 900',
  style: 'italic',
  display: 'block',
  preload: false,
});

/** The CSS font-family list for the canvas, e.g. `'signatureFace', 'signatureFace Fallback'`. */
export const SIGNATURE_FONT_FAMILY = signatureFace.style.fontFamily;

/** The canvas font, minus the size: italic, regular weight. */
export const SIGNATURE_FONT_STYLE = 'italic 400';

/**
 * Resolves once the face can be drawn. A canvas does not wait for a web font:
 * drawing before it loads uses the fallback, and the signer would adopt that.
 * Resolves `false` where the browser has no font loading API (tests) or the
 * file fails, and the caller draws with the fallback rather than showing nothing.
 */
export async function loadSignatureFont(): Promise<boolean> {
  if (typeof document === 'undefined' || !document.fonts?.load) return false;
  try {
    const faces = await document.fonts.load(`${SIGNATURE_FONT_STYLE} 48px ${SIGNATURE_FONT_FAMILY}`);
    return faces.length > 0;
  } catch {
    return false;
  }
}
