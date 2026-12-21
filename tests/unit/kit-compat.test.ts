import { isRedirect } from '@sveltejs/kit';
import { afterEach, describe, expect, it } from 'vitest';
import { cmsPath } from '@carlinacms/sveltekit/kit-compat';
import { redirectExternal } from '@carlinacms/sveltekit/server/kit-compat';
import { setBase } from '../stubs/app-paths.ts';

describe('cmsPath', () => {
  afterEach(() => setBase(''));

  it('returns the resolved path without a base path', () => {
    expect(cmsPath('/admin/pages')).toBe('/admin/pages');
    expect(cmsPath('/en/news/article')).toBe('/en/news/article');
  });

  it('returns the resolved path with the configured base path', () => {
    setBase('/sub');
    expect(cmsPath('/admin/pages')).toBe('/sub/admin/pages');
  });
});

describe('redirectExternal', () => {
  it('throws a redirect with the status and the external location', () => {
    let thrown: unknown;
    try {
      redirectExternal(303, 'https://checkout.example/pay');
    } catch (cause) {
      thrown = cause;
    }
    expect(isRedirect(thrown)).toBe(true);
    expect(thrown).toMatchObject({
      status: 303,
      location: 'https://checkout.example/pay'
    });
  });
});
