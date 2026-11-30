// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SIGNATURE_MAX_DATA_URL_CHARS,
  SIGNATURE_MAX_HEIGHT,
  SIGNATURE_MAX_WIDTH,
  SignatureImageError,
  canvasToSignaturePng,
  fitWithin,
  imageFileToSignaturePng,
  initialsFromName,
  renderTypedSignature,
  trimBounds,
  whiteToTransparent,
} from '../../src/lib/esign/signature-image';
import { installFakeCanvas } from './helpers/fake-canvas';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('signature image helpers', () => {
  it('scales down to fit and never up', () => {
    expect(fitWithin(1600, 300, 800, 300)).toEqual({ width: 800, height: 150 });
    expect(fitWithin(100, 40, 800, 300)).toEqual({ width: 100, height: 40 });
  });

  it('finds the box around visible pixels, and null when there are none', () => {
    const data = new Uint8ClampedArray(5 * 5 * 4);
    expect(trimBounds(data, 5, 5)).toBeNull();
    data[(2 * 5 + 3) * 4 + 3] = 255;
    data[(3 * 5 + 1) * 4 + 3] = 255;
    expect(trimBounds(data, 5, 5)).toEqual({ x: 1, y: 2, width: 3, height: 2 });
  });

  it('makes white transparent and leaves ink alone', () => {
    const px = new Uint8ClampedArray([255, 255, 255, 255, 10, 10, 10, 255]);
    whiteToTransparent(px);
    expect([px[3], px[7]]).toEqual([0, 255]);
  });

  it('takes initials from a name', () => {
    expect(initialsFromName('Maria del  Carmen Lopez')).toBe('MDC');
  });
});

describe('canvasToSignaturePng', () => {
  it('trims to the ink and stays within 800x300', () => {
    const { drawn } = installFakeCanvas({ ink: { x: 0, y: 0, width: 1600, height: 600 } });
    const source = document.createElement('canvas');
    source.width = 1600;
    source.height = 600;
    const url = canvasToSignaturePng(source);
    expect(url.startsWith('data:image/png;base64,')).toBe(true);
    expect(drawn[0]).toEqual({ width: SIGNATURE_MAX_WIDTH, height: SIGNATURE_MAX_HEIGHT });
  });

  it('shrinks again until the encoded value fits the server limit', () => {
    installFakeCanvas({
      ink: { x: 0, y: 0, width: 800, height: 300 },
      encodedLength: (w) => (w > 400 ? 900_000 : 100_000),
    });
    const source = document.createElement('canvas');
    source.width = 800;
    source.height = 300;
    expect(canvasToSignaturePng(source).length).toBeLessThanOrEqual(SIGNATURE_MAX_DATA_URL_CHARS);
  });

  it('refuses an empty canvas with a sentence', () => {
    installFakeCanvas({ ink: { x: 0, y: 0, width: 0, height: 0 } });
    const source = document.createElement('canvas');
    source.width = 10;
    source.height = 10;
    expect(() => canvasToSignaturePng(source)).toThrow(SignatureImageError);
  });
});

describe('renderTypedSignature', () => {
  it('shrinks the type until the whole name fits', () => {
    const { fonts } = installFakeCanvas({ ink: { x: 0, y: 0, width: 700, height: 100 } });
    renderTypedSignature('Maximiliana Alexandra Montgomery-Featherstonehaugh', 'cursive');
    const size = Number(/(\d+)px/.exec(fonts.at(-1) ?? '')?.[1]);
    expect(size).toBeLessThan(160);
    expect(49 * size * 0.5).toBeLessThanOrEqual(SIGNATURE_MAX_WIDTH - 40);
  });
});

describe('imageFileToSignaturePng', () => {
  it('rejects an unsupported type and an oversized file with plain sentences', async () => {
    await expect(
      imageFileToSignaturePng(new File(['x'], 'a.pdf', { type: 'application/pdf' })),
    ).rejects.toThrow('Use a PNG, JPG, GIF, BMP or WebP image.');
    const big = new File([new Uint8Array(3 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' });
    await expect(imageFileToSignaturePng(big)).rejects.toThrow('over 3 MB');
  });

  it('says so when the picture cannot be decoded', async () => {
    class BrokenImage {
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onerror?.());
      }
    }
    vi.stubGlobal('Image', BrokenImage);
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    await expect(
      imageFileToSignaturePng(new File(['x'], 'a.jpg', { type: 'image/jpeg' })),
    ).rejects.toThrow('We could not read that image');
  });

  it('turns a decoded JPG into a transparent, trimmed PNG', async () => {
    class GoodImage {
      onload: (() => void) | null = null;
      naturalWidth = 1000;
      naturalHeight = 400;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', GoodImage);
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    installFakeCanvas({ ink: { x: 100, y: 50, width: 600, height: 200 } });
    const url = await imageFileToSignaturePng(new File(['x'], 'a.jpg', { type: 'image/jpeg' }));
    expect(url.startsWith('data:image/png;base64,')).toBe(true);
  });
});
