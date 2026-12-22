import { afterEach, describe, expect, it } from 'vitest';
import { cmsPath } from '@carlinacms/sveltekit/paths';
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
