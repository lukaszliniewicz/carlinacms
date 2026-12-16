import { readFile } from 'node:fs/promises';
import type { Cookies } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';

const page = {
  id: 'page-1',
  locale: 'en',
  slug: 'about',
  kind: 'standard',
  pageGroupId: 'group-1',
  sourcePageId: undefined,
  href: undefined
};

vi.mock('@carlinacms/sveltekit/server/content/repository', () => ({
  getPage: vi.fn(async () => page),
  getPageVariants: vi.fn(async () => [page])
}));
vi.mock('@carlinacms/sveltekit/server/edit-mode', () => ({
  resolveEditMode: vi.fn(() => false)
}));
vi.mock('@carlinacms/sveltekit/server/locale', () => ({
  getSiteConfiguration: vi.fn(async () => ({ primaryLocale: 'en' }))
}));
vi.mock('@carlinacms/sveltekit/seo', () => ({
  localizedPath: (item: { locale: string }) => `/${item.locale}`
}));
vi.mock('$lib/site/application', () => ({}));
vi.mock('../../apps/reference-site/src/lib/site/registry', () => ({
  northstarCmsRegistry: {
    blocks: [{ kind: 'paragraph' }, { kind: 'call-to-action', fields: [] }],
    getEditableSurfacesFor: vi.fn(() => []),
    getPageEditorProfile: vi.fn(() => undefined)
  }
}));
vi.mock(
  '../../apps/reference-site/src/lib/site/server/application-runtime',
  () => ({
    northstarApplicationRuntime: {
      decoratePage: vi.fn(async (item: unknown) => item),
      decoratePages: vi.fn(async (items: unknown) => items),
      resolvePageModules: vi.fn(async () => ({}))
    }
  })
);

import { loadPublicPage } from '../../apps/reference-site/src/lib/site/server/load-public-page';

function fakeCookies(): Cookies {
  return {
    get: () => undefined,
    set: vi.fn(),
    delete: vi.fn(),
    getAll: () => [],
    serialize: () => ''
  } as unknown as Cookies;
}

function makeRequest(locals: Record<string, unknown>) {
  return {
    locals: locals as unknown as App.Locals,
    url: new URL('https://example.test/en/about'),
    cookies: fakeCookies()
  };
}

describe('loadPublicPage interfaceLanguage', () => {
  it('gives a signed-in editor the interface language', async () => {
    const data = await loadPublicPage(
      'en',
      'about',
      makeRequest({
        user: { id: 'user-1', role: 'editor' },
        session: { id: 'session-1' },
        passwordChangeRequired: false,
        interfaceLanguage: 'pl'
      })
    );
    expect(data).toMatchObject({
      interfaceLanguage: 'pl',
      isAdmin: false,
      dataBlocks: [{ kind: 'call-to-action', fields: [] }]
    });
  });

  it('gives an anonymous visitor no interfaceLanguage', async () => {
    const data = await loadPublicPage(
      'en',
      'about',
      makeRequest({
        user: null,
        session: null,
        passwordChangeRequired: false,
        interfaceLanguage: 'pl'
      })
    );
    expect('interfaceLanguage' in data).toBe(false);
    expect('dataBlocks' in data).toBe(false);
  });

  it('adds it only for a signed-in user in the template copy too', async () => {
    const [template, reference] = await Promise.all([
      readFile(
        'packages/cms-cli/template/site/src/lib/site/server/load-public-page.ts',
        'utf8'
      ),
      readFile(
        'apps/reference-site/src/lib/site/server/load-public-page.ts',
        'utf8'
      )
    ]);
    for (const source of [template, reference]) {
      expect(source).toContain(
        'interfaceLanguage: request.locals.interfaceLanguage,'
      );
      expect(source).toMatch(/dataBlocks: \w+\.blocks\.filter\(isDataBlock\)/);
      expect(source).toContain('...(request.locals.user');
    }
  });
});
