import { describe, expect, it } from 'vitest';
import { NAV_COOKIE, parseNavCookie, serializeNavCookie } from '@/components/layout/nav-cookie';

describe('nav cookie', () => {
  it.each([
    undefined,
    '',
    'x',
    '%E0%A4%A',
    '[]',
    'null',
    '{"expanded":"no"}',
    '{"expanded":true,"closed":{}}',
    '{"expanded":true,"closed":[1]}',
    'a'.repeat(10_000),
    '{"expanded":true,"closed":["' + 'a'.repeat(61) + '"]}',
    JSON.stringify({ expanded: true, closed: Array.from({ length: 13 }, (_, i) => `g${i}`) }),
    '{"expanded":true,"closed":[],"pad":"' + 'a'.repeat(1100) + '"}',
  ])('unreadable %#: null', (raw) => {
    expect(parseNavCookie(raw)).toBeNull();
  });

  it('accepts a value at the limits', () => {
    const closed = Array.from({ length: 12 }, () => 'a'.repeat(60));
    const raw = JSON.stringify({ expanded: true, closed });
    expect(raw.length).toBeLessThanOrEqual(1024);
    expect(parseNavCookie(raw)).toEqual({ expanded: true, closed });
  });

  it('parses a decoded value that contains a literal %', () => {
    expect(parseNavCookie('{"expanded":true,"closed":["100%"]}')).toEqual({ expanded: true, closed: ['100%'] });
  });

  it('rejects a value one character over 1024', () => {
    const base = '{"expanded":true,"closed":[],"p":""}';
    const raw = '{"expanded":true,"closed":[],"p":"' + 'a'.repeat(1025 - base.length) + '"}';
    expect(raw.length).toBe(1025);
    expect(parseNavCookie(raw)).toBeNull();
  });

  it('round-trips', () => {
    const s = { expanded: false, closed: ['Community', 'Admin'] };
    const c = serializeNavCookie(s, true);
    expect(c).toMatch(/; Path=\/; Max-Age=31536000; SameSite=Lax; Secure$/);
    expect(c).not.toContain('Domain');
    const encoded = c.split(';')[0]!.slice(`${NAV_COOKIE}=`.length);
    expect(parseNavCookie(encoded)).toEqual(s);
    expect(parseNavCookie(decodeURIComponent(encoded))).toEqual(s);
  });

  it('omits Secure on http', () => {
    expect(serializeNavCookie({ expanded: true, closed: [] }, false)).not.toContain('Secure');
  });
});
