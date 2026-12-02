import { describe, expect, it } from 'vitest';
import { formatTimeLeft } from '../compliance/time-left';

const H = 60 * 60 * 1000;
const D = 24 * H;
const now = new Date('2026-12-01T12:00:00Z');

describe('formatTimeLeft', () => {
  it.each([
    [+5 * D, false, '5 days left'], [+5 * D - 1, false, '4 days left'],
    [+48 * H, false, '2 days left'], [+48 * H - 1, false, '47 hours left'],
    [+36 * H, false, '36 hours left'], [+H, false, '1 hour left'], [+H - 1, false, 'less than 1 hour left'],
    [0, false, 'less than 1 hour left'], [-2 * D, false, 'less than 1 hour left'],
    [-3 * D, true, '3 days overdue'], [-48 * H, true, '2 days overdue'], [-47 * H, true, '47 hours overdue'],
    [-H, true, '1 hour overdue'], [-1, true, 'less than 1 hour overdue'], [+D, true, 'less than 1 hour overdue'],
  ])('%d overdue=%s -> %s', (ms, overdue, want) =>
    expect(formatTimeLeft(new Date(+now + ms).toISOString(), now, { overdue })).toBe(want));

  it('throws a TypeError naming a value it cannot parse', () => {
    expect(() => formatTimeLeft('not-a-date', now, { overdue: false })).toThrow(TypeError);
    expect(() => formatTimeLeft('not-a-date', now, { overdue: false })).toThrow(/not-a-date/);
  });
});
