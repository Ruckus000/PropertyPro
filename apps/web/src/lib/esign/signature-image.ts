/**
 * Turns anything a signer produces (a drawing, a typed name, an uploaded
 * photo) into one kind of image: a PNG with a transparent background, trimmed
 * to its ink, no larger than 800x300, and short enough for the server's limit
 * on a signature value.
 */

export const SIGNATURE_MAX_WIDTH = 800;
export const SIGNATURE_MAX_HEIGHT = 300;
/** The server rejects a signature value longer than this many characters. */
export const SIGNATURE_MAX_DATA_URL_CHARS = 400_000;
export const SIGNATURE_MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
export const SIGNATURE_ACCEPTED_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/bmp',
  'image/webp',
] as const;

/** Uploads are decoded no larger than this before trimming, to bound memory. */
const DECODE_MAX_SIDE = 2400;
/** A pixel with every channel at or above this counts as paper, not ink. */
const WHITE_THRESHOLD = 235;
const ALPHA_THRESHOLD = 8;

const INK = '#000'; // design-tokens:exempt — the stored signature bitmap is literal black ink

/** A message that is safe to show a signer as it is. */
export class SignatureImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SignatureImageError';
  }
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Scales down to fit, never up. */
export function fitWithin(
  width: number,
  height: number,
  maxWidth: number,
  maxHeight: number,
): { width: number; height: number } {
  const ratio = Math.min(1, maxWidth / width, maxHeight / height);
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

/** The smallest box holding every visible pixel, or null when there is none. */
export function trimBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): Box | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) > ALPHA_THRESHOLD) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** Makes near-white pixels transparent, in place. */
export function whiteToTransparent(data: Uint8ClampedArray): void {
  for (let i = 0; i < data.length; i += 4) {
    if (
      (data[i] ?? 0) >= WHITE_THRESHOLD &&
      (data[i + 1] ?? 0) >= WHITE_THRESHOLD &&
      (data[i + 2] ?? 0) >= WHITE_THRESHOLD
    ) {
      data[i + 3] = 0;
    }
  }
}

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new SignatureImageError(
      'This browser cannot prepare a signature image. Try another browser.',
    );
  }
  return ctx;
}

/**
 * Crops the canvas to its ink, scales it down to the size limit and encodes it,
 * shrinking further if the result is still too long to send.
 */
export function canvasToSignaturePng(source: HTMLCanvasElement): string {
  const sourceCtx = context2d(source);
  const image = sourceCtx.getImageData(0, 0, source.width, source.height);
  const box = trimBounds(image.data, image.width, image.height);
  if (!box) {
    throw new SignatureImageError('There is nothing to sign with yet. Add your signature first.');
  }

  let target = fitWithin(box.width, box.height, SIGNATURE_MAX_WIDTH, SIGNATURE_MAX_HEIGHT);
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const out = document.createElement('canvas');
    out.width = target.width;
    out.height = target.height;
    const ctx = context2d(out);
    ctx.drawImage(source, box.x, box.y, box.width, box.height, 0, 0, target.width, target.height);
    const url = out.toDataURL('image/png');
    if (url.length <= SIGNATURE_MAX_DATA_URL_CHARS) return url;
    target = {
      width: Math.max(1, Math.floor(target.width * 0.75)),
      height: Math.max(1, Math.floor(target.height * 0.75)),
    };
  }
  throw new SignatureImageError('That image is too detailed. Try drawing or typing your signature instead.');
}

/**
 * Renders typed text as a signature image. The text is measured and the type
 * size reduced until it fits, so a long name is never cut off. `fontStyle` is
 * what the CSS font shorthand puts before the size, such as `italic 400`.
 */
export function renderTypedSignature(text: string, fontStack: string, fontStyle = ''): string {
  const value = text.trim();
  if (!value) throw new SignatureImageError('Type your name first.');

  const work = document.createElement('canvas');
  work.width = SIGNATURE_MAX_WIDTH;
  work.height = SIGNATURE_MAX_HEIGHT;
  const ctx = context2d(work);
  const maxTextWidth = SIGNATURE_MAX_WIDTH - 40;

  const font = (size: number) => `${fontStyle} ${size}px ${fontStack}`.trim();
  let size = 160;
  while (size > 12) {
    ctx.font = font(size);
    if (ctx.measureText(value).width <= maxTextWidth) break;
    size -= 4;
  }
  ctx.font = font(size);
  ctx.fillStyle = INK;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(value, SIGNATURE_MAX_WIDTH / 2, SIGNATURE_MAX_HEIGHT / 2);
  return canvasToSignaturePng(work);
}

function decodeImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('decode failed'));
    };
    img.src = url;
  });
}

/** An uploaded picture of a signature, made transparent and trimmed. */
export async function imageFileToSignaturePng(file: Blob): Promise<string> {
  if (!(SIGNATURE_ACCEPTED_TYPES as readonly string[]).includes(file.type)) {
    throw new SignatureImageError('Use a PNG, JPG, GIF, BMP or WebP image.');
  }
  if (file.size > SIGNATURE_MAX_UPLOAD_BYTES) {
    throw new SignatureImageError('That file is over 3 MB. Choose a smaller image.');
  }

  let img: HTMLImageElement;
  try {
    img = await decodeImage(file);
  } catch {
    throw new SignatureImageError(
      'We could not read that image. Try another file, or draw or type your signature.',
    );
  }

  const natural = { width: img.naturalWidth || img.width, height: img.naturalHeight || img.height };
  if (!natural.width || !natural.height) {
    throw new SignatureImageError(
      'We could not read that image. Try another file, or draw or type your signature.',
    );
  }
  const size = fitWithin(natural.width, natural.height, DECODE_MAX_SIDE, DECODE_MAX_SIDE);
  const work = document.createElement('canvas');
  work.width = size.width;
  work.height = size.height;
  const ctx = context2d(work);
  ctx.drawImage(img, 0, 0, size.width, size.height);
  const pixels = ctx.getImageData(0, 0, size.width, size.height);
  whiteToTransparent(pixels.data);
  ctx.putImageData(pixels, 0, 0);
  return canvasToSignaturePng(work);
}

/** Initials from a full name, for prefilling the Type tab. */
export function initialsFromName(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase())
    .slice(0, 3)
    .join('');
}
