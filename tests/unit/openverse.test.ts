import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatOpenverseLicence,
  isBlockedNetworkAddress,
  normalizeOpenverseImage,
  normalizeOpenverseImportCandidate,
  searchOpenverseImages
} from '@carlinacms/media/server/openverse';

const apiImage = {
  id: '7aa7f666-f502-47a5-bb49-3eb626cf0765',
  title: 'Interfaith dialogue',
  creator: 'Example photographer',
  creator_url: 'https://example.org/creator',
  license: 'by-sa',
  license_version: '4.0',
  license_url: 'https://creativecommons.org/licenses/by-sa/4.0/',
  foreign_landing_url: 'https://example.org/work',
  url: 'https://images.example.org/work.jpg',
  width: 1600,
  height: 900,
  attribution:
    '“Interfaith dialogue” by Example photographer is licensed under CC BY-SA 4.0.'
};

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.OPENVERSE_CLIENT_ID;
  delete process.env.OPENVERSE_CLIENT_SECRET;
});

describe('Openverse media integration', () => {
  it('normalizes result metadata and keeps attribution and source links', () => {
    const image = normalizeOpenverseImage(apiImage);
    expect(image).toMatchObject({
      id: apiImage.id,
      title: apiImage.title,
      creator: apiImage.creator,
      licence: 'CC BY–SA 4.0',
      landingUrl: apiImage.foreign_landing_url,
      attribution: apiImage.attribution,
      thumbnail: `/api/admin/media/openverse/preview/${apiImage.id}`
    });
    expect(
      normalizeOpenverseImage({
        ...apiImage,
        foreign_landing_url: 'http://example.org/work'
      })
    ).toBeNull();
    expect(formatOpenverseLicence('cc0', '1.0')).toBe('CC0 1.0');
    expect(formatOpenverseLicence('pdm', '1.0')).toBe('Public Domain Mark 1.0');
  });

  it('blocks loopback, private, link-local and mapped private addresses', () => {
    expect(isBlockedNetworkAddress('127.0.0.1')).toBe(true);
    expect(isBlockedNetworkAddress('10.0.0.1')).toBe(true);
    expect(isBlockedNetworkAddress('169.254.4.2')).toBe(true);
    expect(isBlockedNetworkAddress('192.168.1.2')).toBe(true);
    expect(isBlockedNetworkAddress('::1')).toBe(true);
    expect(isBlockedNetworkAddress('fd12::1')).toBe(true);
    expect(isBlockedNetworkAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isBlockedNetworkAddress('1.1.1.1')).toBe(false);
    expect(isBlockedNetworkAddress('2606:4700:4700::1111')).toBe(false);
  });

  it('searches anonymously when credentials are absent', async () => {
    const request = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            result_count: 1,
            page_count: 1,
            results: [apiImage]
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    );
    vi.stubGlobal('fetch', request);
    const result = await searchOpenverseImages('dialogue', 1);
    expect(result.credentialSource).toBe('anonymous');
    expect(result.results).toHaveLength(1);
    const [url, options] = request.mock.calls[0];
    expect(String(url)).toContain('/v1/images/?');
    expect(String(url)).toContain('extension=jpg%2Cpng%2Cwebp');
    expect((options as RequestInit).headers).toEqual({
      accept: 'application/json'
    });
  });

  it('exchanges an optional client pair server-side and uses the bearer token', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ access_token: 'test-token', expires_in: 3600 }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            result_count: 1,
            page_count: 1,
            results: [apiImage]
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );
    vi.stubGlobal('fetch', request);
    const result = await searchOpenverseImages('dialogue', 1, {
      clientId: 'test-client-id',
      clientSecret: 'test-client-secret'
    });
    expect(result.credentialSource).toBe('provided');
    expect(request).toHaveBeenCalledTimes(2);
    expect(String(request.mock.calls[0][0])).toContain(
      '/v1/auth_tokens/token/'
    );
    expect(String((request.mock.calls[0][1] as RequestInit).body)).toContain(
      'grant_type=client_credentials'
    );
    expect((request.mock.calls[1][1] as RequestInit).headers).toMatchObject({
      authorization: 'Bearer test-token'
    });
  });

  it('accepts a sanitized browser result only for secure Openverse imports', () => {
    const candidate = normalizeOpenverseImportCandidate({
      ...normalizeOpenverseImage(apiImage),
      thumbnail: `https://api.openverse.org/v1/images/${apiImage.id}/thumb/`
    });
    expect(candidate).toMatchObject({
      id: apiImage.id,
      imageUrl: apiImage.url,
      landingUrl: apiImage.foreign_landing_url
    });
    expect(
      normalizeOpenverseImportCandidate({
        ...candidate,
        imageUrl: 'http://images.example.org/work.jpg'
      })
    ).toBeNull();
  });

  it('marks an upstream challenge as safe for anonymous browser fallback', async () => {
    const request = vi.fn<typeof fetch>(
      async () =>
        new Response('<html>challenge</html>', {
          status: 403,
          headers: { 'content-type': 'text/html', 'cf-mitigated': 'challenge' }
        })
    );
    vi.stubGlobal('fetch', request);
    await expect(searchOpenverseImages('dialogue', 1)).rejects.toMatchObject({
      status: 403,
      allowsAnonymousBrowserFallback: true
    });
  });
});
