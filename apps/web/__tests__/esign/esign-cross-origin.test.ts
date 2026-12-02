import { describe, expect, it } from 'vitest';
import { refuseCrossOrigin } from '@/lib/esign/access-cookie';

const URL_ = 'https://sunset.getpropertypro.com/api/v1/esign/sign/ext/slug';

function req(headers: Record<string, string>) {
  return { url: URL_, headers: new Headers({ host: 'sunset.getpropertypro.com', ...headers }) };
}

describe('refuseCrossOrigin', () => {
  it('lets the signing page post to its own host', () => {
    expect(() => refuseCrossOrigin(req({ origin: 'https://sunset.getpropertypro.com', 'sec-fetch-site': 'same-origin' }))).not.toThrow();
  });

  it('lets a request with no browser headers through, since it carries no cookie', () => {
    expect(() => refuseCrossOrigin(req({}))).not.toThrow();
  });

  it('refuses another association on a sibling subdomain, which SameSite=Lax would let send the cookie', () => {
    expect(() => refuseCrossOrigin(req({ origin: 'https://palm.getpropertypro.com', 'sec-fetch-site': 'same-site' }))).toThrow(
      /did not come from the signing page/,
    );
    expect(() => refuseCrossOrigin(req({ origin: 'https://palm.getpropertypro.com' }))).toThrow(/did not come from the signing page/);
  });

  it('refuses another site, and a browser that says so without an Origin', () => {
    expect(() => refuseCrossOrigin(req({ origin: 'https://evil.example' }))).toThrow(/did not come from the signing page/);
    expect(() => refuseCrossOrigin(req({ 'sec-fetch-site': 'cross-site' }))).toThrow(/did not come from the signing page/);
    expect(() => refuseCrossOrigin(req({ origin: 'null' }))).toThrow(/did not come from the signing page/);
  });

  it('accepts the host a proxy passed on', () => {
    expect(() =>
      refuseCrossOrigin({
        url: 'http://internal:3000/api/v1/esign/sign/ext/slug',
        headers: new Headers({ host: 'internal:3000', 'x-forwarded-host': 'sunset.getpropertypro.com', origin: 'https://sunset.getpropertypro.com' }),
      }),
    ).not.toThrow();
  });
});
