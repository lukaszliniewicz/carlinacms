import { beforeEach, describe, expect, it, vi } from 'vitest';
import { coreLocaleMessageKeys } from '@carlinacms/core/message-keys';

// A production site reads its interface messages from the database and
// refuses an incomplete catalogue. A key the engine adds in a later release
// is missing from every stored catalogue until `pnpm db:seed` stores it, so
// the loader fills it with the built-in text instead of failing the page.

const state = vi.hoisted(() => ({
  stored: {} as Record<string, string>,
  namespaces: [] as {
    id: string;
    moduleId: string;
    keys: readonly string[];
    defaultMessages?: Record<string, Record<string, string>>;
  }[]
}));

vi.mock('@carlinacms/sveltekit/server/runtime-config', () => ({
  contentFallbackAllowed: false
}));
vi.mock('@carlinacms/sveltekit/server/db', () => {
  const chain = {
    from: () => chain,
    where: () => chain,
    limit: async () => [{ locale: 'de', payload: state.stored }]
  };
  return { db: { select: () => chain } };
});
vi.mock('@carlinacms/sveltekit/server/db/json', () => ({
  fromJsonColumn: (value: unknown) => value
}));
vi.mock('@carlinacms/sveltekit/server/request-cache', () => ({
  memoizeRequest: (_key: string, load: () => unknown) => load()
}));
vi.mock('@carlinacms/sveltekit/server/server-cache', () => ({
  memoizeServer: (_key: string, _ttl: number, load: () => unknown) => load()
}));
vi.mock('@carlinacms/core/application-context', () => ({
  getConfiguredCmsRegistry: () => ({ messageNamespaces: state.namespaces }),
  getConfiguredSiteDefinition: () => ({
    localization: { fallbackLocale: 'en' }
  })
}));

import { defaultLocaleMessages } from '@carlinacms/sveltekit/i18n/messages';

// The test setup has already loaded the locale service with the real
// database, so each test loads a fresh copy that sees the mocks.
async function getLocaleMessages(code: string) {
  vi.resetModules();
  const locale = await import('@carlinacms/sveltekit/server/locale');
  return locale.getLocaleMessages(code);
}

const added = [
  'skipToContent',
  'footerNavigation',
  'themeUseLight',
  'themeUseDark',
  'themeUseSystem'
];

beforeEach(() => {
  state.namespaces = [
    { id: 'core.ui', moduleId: 'core', keys: coreLocaleMessageKeys }
  ];
  // A German catalogue stored before this release, with one edited label.
  state.stored = Object.fromEntries(
    Object.entries(defaultLocaleMessages.de!).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined && !added.includes(entry[0])
    )
  );
  state.stored.home = 'Start';
});

describe('a stored catalogue without a newer engine key', () => {
  it('takes the built-in text for the missing key and keeps the stored ones', async () => {
    const messages = await getLocaleMessages('de');

    expect(messages.skipToContent).toBe('Zum Inhalt springen');
    expect(messages.footerNavigation).toBe('Fußzeilennavigation');
    expect(messages.themeUseLight).toBe('Helles Design verwenden');
    expect(messages.home).toBe('Start');
  });

  it('still refuses a key that has no text anywhere', async () => {
    state.namespaces.push({
      id: 'site.labels',
      moduleId: 'site',
      keys: ['siteOnlyLabel']
    });

    await expect(getLocaleMessages('de')).rejects.toThrow(
      'Locale messages for de are incomplete: siteOnlyLabel.'
    );
  });
});
