import { describe, expect, it } from 'vitest';
import {
  refuseCrossSiteRequest,
  trustedOriginSet
} from '@carlinacms/sveltekit/server/cross-site-requests';
import { carlinaCmsCsrf } from '@carlinacms/sveltekit/vite';

const site = 'https://site.example';
const elsewhere = 'https://elsewhere.example';
const form = 'application/x-www-form-urlencoded';

interface Sent {
  method?: string;
  path?: string;
  headers?: Record<string, string>;
  trusted?: readonly string[];
}

function refusal({
  method = 'POST',
  path = '/en/contact',
  headers = {},
  trusted
}: Sent) {
  const url = new URL(path, site);
  return refuseCrossSiteRequest(
    new Request(url, { method, headers }),
    url,
    trustedOriginSet(trusted)
  );
}

describe('the cross-site request check', () => {
  it.each([
    form,
    `${form}; charset=utf-8`,
    'Application/X-WWW-Form-Urlencoded',
    'multipart/form-data; boundary=x',
    'text/plain',
    'text/ping',
    'application/x-sveltekit-formdata'
  ])('refuses %s from another site', async (type) => {
    const response = refusal({
      headers: { 'content-type': type, origin: elsewhere }
    });
    expect(response?.status).toBe(403);
    expect(await response?.text()).toBe(
      'Cross-site POST form submissions are forbidden'
    );
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    'refuses a %s without a content type or an origin',
    (method) => {
      expect(refusal({ method })?.status).toBe(403);
    }
  );

  it('refuses an opaque origin and an origin that only resembles the site', () => {
    for (const origin of [
      'null',
      'http://site.example',
      'https://site.example:8443',
      'https://site.example.elsewhere.example'
    ]) {
      expect(
        refusal({ headers: { 'content-type': form, origin } })?.status
      ).toBe(403);
    }
  });

  it('answers JSON to a client that asks for it', async () => {
    const response = refusal({ headers: { accept: 'application/json' } });
    expect(response?.status).toBe(403);
    expect(await response?.json()).toEqual({
      message: 'Cross-site POST form submissions are forbidden'
    });
  });

  it("lets the site's own forms, reads and preflighted types through", () => {
    expect(
      refusal({ headers: { 'content-type': form, origin: site } })
    ).toBeUndefined();
    expect(
      refusal({ method: 'DELETE', headers: { origin: site } })
    ).toBeUndefined();
    expect(
      refusal({ method: 'GET', headers: { origin: elsewhere } })
    ).toBeUndefined();
    expect(
      refusal({
        headers: { 'content-type': 'application/json', origin: elsewhere }
      })
    ).toBeUndefined();
  });

  it('lets a Bearer credential through, which a browser never adds itself', () => {
    expect(
      refusal({ method: 'DELETE', headers: { authorization: 'Bearer token' } })
    ).toBeUndefined();
    expect(
      refusal({ method: 'DELETE', headers: { authorization: 'bearer token' } })
    ).toBeUndefined();
  });

  it('checks a Bearer request that also carries cookies', () => {
    const headers = {
      'content-type': form,
      authorization: 'Bearer token',
      cookie: 'session=1'
    };
    expect(
      refusal({ headers: { ...headers, origin: elsewhere } })?.status
    ).toBe(403);
    expect(refusal({ headers })?.status).toBe(403);
    expect(refusal({ headers: { ...headers, origin: site } })).toBeUndefined();
  });

  it.each(['Basic dXNlcjpwYXNz', 'Negotiate abc', 'Digest abc', 'Bearer', ''])(
    'refuses the browser-sent or empty credential "%s"',
    (authorization) => {
      expect(
        refusal({
          headers: { 'content-type': form, origin: elsewhere, authorization }
        })?.status
      ).toBe(403);
    }
  );

  it.each(['/api/auth/oauth2/token', '/api/auth/oauth2/revoke'])(
    'lets an OAuth client post to %s, and nothing else',
    (path) => {
      const headers = { 'content-type': form };
      expect(refusal({ path, headers })).toBeUndefined();
      expect(
        refusal({ path, headers: { ...headers, cookie: 'session=1' } })?.status
      ).toBe(403);
      expect(refusal({ path, headers, method: 'DELETE' })?.status).toBe(403);
      expect(refusal({ path: `${path}/`, headers })?.status).toBe(403);
      expect(refusal({ path: `/en${path}`, headers })?.status).toBe(403);
    }
  );

  it.each([
    '/api/auth/oauth2/register',
    '/api/auth/oauth2/consent',
    '/api/auth/sign-in/email',
    '/api/auth/sign-out'
  ])('still checks %s, which reads or sets the session', (path) => {
    expect(
      refusal({ path, headers: { 'content-type': form, origin: elsewhere } })
        ?.status
    ).toBe(403);
  });

  it('accepts exactly the listed trusted origins', () => {
    const trusted = ['https://payments.example'];
    expect(
      refusal({
        trusted,
        headers: { 'content-type': form, origin: 'https://payments.example' }
      })
    ).toBeUndefined();
    expect(
      refusal({ trusted, headers: { 'content-type': form, origin: elsewhere } })
        ?.status
    ).toBe(403);
    expect(
      refusal({ trusted, headers: { 'content-type': form } })?.status
    ).toBe(403);
  });

  it.each(['*', 'null', '', 'payments.example', 'https://payments.example/'])(
    'refuses the trusted origin "%s"',
    (value) => {
      expect(() => trustedOriginSet([value])).toThrow(/exact origins/u);
    }
  );

  it("switches SvelteKit's own check off through its supported option", () => {
    expect(carlinaCmsCsrf).toEqual({ trustedOrigins: ['*'] });
  });
});
