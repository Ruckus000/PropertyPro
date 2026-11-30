import { vi } from 'vitest';

export interface FakeCanvasOptions {
  /** The ink rectangle inside any canvas, in that canvas's own pixels. */
  ink?: { x: number; y: number; width: number; height: number };
  /** Characters a canvas encodes to, as a function of its width. */
  encodedLength?: (canvasWidth: number) => number;
  /** Width of a measured string at a font size. */
  measure?: (text: string, fontSize: number) => number;
}

/**
 * jsdom has no 2D canvas. This stands in for one just far enough for the
 * signature code: it reports an ink rectangle and records every drawn size.
 */
export function installFakeCanvas(options: FakeCanvasOptions = {}) {
  const ink = options.ink ?? { x: 10, y: 20, width: 100, height: 40 };
  const drawn: { width: number; height: number }[] = [];
  const fonts: string[] = [];

  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the context below is a plain object and needs its canvas
    const canvas = this;
    const ctx = {
      font: '',
      fillStyle: '',
      textBaseline: '',
      textAlign: '',
      scale: vi.fn(),
      fillText: vi.fn(function (this: { font: string }) {
        fonts.push(this.font);
      }),
      measureText: vi.fn(function (this: { font: string }, text: string) {
        const size = Number(/(\d+)px/.exec(this.font)?.[1] ?? 0);
        return { width: options.measure ? options.measure(text, size) : text.length * size * 0.5 };
      }),
      putImageData: vi.fn(),
      drawImage: vi.fn((_src: unknown, ...args: number[]) => {
        const dw = args.length === 8 ? args[6] : args[2];
        const dh = args.length === 8 ? args[7] : args[3];
        drawn.push({ width: dw as number, height: dh as number });
      }),
      getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => {
        const data = new Uint8ClampedArray(w * h * 4);
        for (let y = ink.y; y < ink.y + ink.height && y < h; y += 1) {
          for (let x = ink.x; x < ink.x + ink.width && x < w; x += 1) {
            data[(y * w + x) * 4 + 3] = 255;
          }
        }
        return { data, width: w, height: h };
      }),
    };
    void canvas;
    return ctx as unknown as CanvasRenderingContext2D;
  } as never);

  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    const length = options.encodedLength ? options.encodedLength(this.width) : 60;
    return `data:image/png;base64,${'A'.repeat(Math.max(0, length - 22))}`;
  });

  return { drawn, fonts };
}
