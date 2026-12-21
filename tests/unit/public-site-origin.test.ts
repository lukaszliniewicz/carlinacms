import { afterEach, describe, expect, it, vi } from 'vitest';
import { publicSiteOrigin } from '@carlinacms/sveltekit/server/public-origin';
import { handleRobotsTxt } from '@carlinacms/sveltekit/server/seo-routes';

vi.mock('@carlinacms/sveltekit/server/presentation-service', () => ({
  readSiteSeoSettings: async () => ({ ok: true, data: { payload: {} } })
}));

describe('the server-side site origin', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('prefers the origin the caller passes', () => {
    vi.stubEnv('PUBLIC_SITE_URL', 'https://configured.example');
    expect(publicSiteOrigin('https://passed.example')).toBe(
      'https://passed.example'
    );
  });

  it('reads PUBLIC_SITE_URL from the process environment otherwise', () => {
    vi.stubEnv('PUBLIC_SITE_URL', 'https://configured.example');
    expect(publicSiteOrigin()).toBe('https://configured.example');
  });

  it('reads ORIGIN when PUBLIC_SITE_URL is unset', () => {
    vi.stubEnv('PUBLIC_SITE_URL', undefined);
    vi.stubEnv('ORIGIN', 'https://origin.example');
    expect(publicSiteOrigin()).toBe('https://origin.example');
  });

  it('falls back to the development origin when nothing is set', () => {
    vi.stubEnv('PUBLIC_SITE_URL', undefined);
    vi.stubEnv('ORIGIN', undefined);
    expect(publicSiteOrigin()).toBe('http://127.0.0.1:5173');
  });

  it('names the configured origin in robots.txt when no origin is passed', async () => {
    vi.stubEnv('PUBLIC_SITE_URL', 'https://configured.example');
    vi.stubEnv('STAGING_NOINDEX', 'false');
    const body = await (await handleRobotsTxt()).text();
    expect(body).toContain('Sitemap: https://configured.example/sitemap.xml');
  });
});
