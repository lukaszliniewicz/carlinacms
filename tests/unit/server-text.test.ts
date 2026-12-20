import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  serverCode,
  serverTextCatalogue,
  serverTextParts,
  translateDefaultLabel,
  translateServerText
} from '../../packages/cms-sveltekit/src/i18n/server-text';

describe('translating a server message by its code', () => {
  it('shows the catalogue text for a known code in each language', () => {
    const text = {
      code: 'content.invalid_media_focal_point',
      message: 'Media focal points must be between 0 and 100.'
    };
    expect(translateServerText(text, 'en')).toBe(
      'The focal point must be between 0 and 100.'
    );
    expect(translateServerText(text, 'pl')).toBe(
      'Punkt ogniskowy musi być w zakresie od 0 do 100.'
    );
    expect(translateServerText(text, 'de')).toBe(
      'Der Brennpunkt muss zwischen 0 und 100 liegen.'
    );
  });

  it('shows the server English unchanged for an unknown or missing code', () => {
    expect(
      translateServerText(
        { code: 'content.no_such_code', message: 'Server words.' },
        'pl'
      )
    ).toBe('Server words.');
    expect(translateServerText({ message: 'Server words.' }, 'pl')).toBe(
      'Server words.'
    );
    expect(
      translateServerText({ code: '  ', message: 'Server words.' }, 'de')
    ).toBe('Server words.');
  });

  it('fills placeholders from params, and falls back while a value is missing', () => {
    const text = {
      code: 'content.field_too_short',
      message: 'Use at least 12 characters.',
      params: { label: 'Promo label', minimum: 12 }
    };
    expect(translateServerText(text, 'en')).toBe(
      'Use at least 12 characters: Promo label.'
    );
    expect(translateServerText(text, 'pl')).toBe(
      'Minimalna liczba znaków: 12. Pole: Promo label.'
    );
    expect(translateServerText(text, 'de')).toBe(
      'Geben Sie mindestens 12 Zeichen ein: Promo label.'
    );
    // Without the number the wording cannot be formed, so the server's
    // sentence stands rather than a placeholder reaching the editor.
    expect(
      translateServerText({ ...text, params: { label: 'Promo label' } }, 'pl')
    ).toBe('Use at least 12 characters.');
  });

  it('finds Better Auth codes after qualifying and lower-casing them', () => {
    expect(serverCode('auth', 'INVALID_EMAIL_OR_PASSWORD')).toBe(
      'auth.invalid_email_or_password'
    );
    expect(serverCode('auth', 'auth.INVALID_CODE')).toBe('auth.invalid_code');
    expect(serverCode('content', undefined)).toBeUndefined();
    expect(
      translateServerText(
        {
          code: serverCode('auth', 'INVALID_EMAIL_OR_PASSWORD'),
          message: 'Invalid email or password'
        },
        'pl'
      )
    ).toBe('Adres e-mail lub hasło są nieprawidłowe.');
  });

  it('qualifies colliding validation codes by domain', () => {
    // `unsupported_schema` exists in brand, theme and seo producers.
    expect(
      translateServerText(
        { code: 'brand.unsupported_schema', message: 'Wrong form.' },
        'pl'
      )
    ).toBe('Te wartości marki nie mają oczekiwanej formy.');
    expect(
      translateServerText(
        { code: 'theme.unsupported_schema', message: 'Wrong form.' },
        'pl'
      )
    ).toBe('Te wartości motywu nie mają oczekiwanej formy.');
    expect(
      translateServerText(
        { code: 'seo.unsupported_schema', message: 'Wrong form.' },
        'pl'
      )
    ).toBe('Te ustawienia wyszukiwarek nie mają oczekiwanej formy.');
    expect(
      translateServerText(
        { code: 'unsupported_schema', message: 'Wrong form.' },
        'pl'
      )
    ).toBe('Wrong form.');
  });

  it('shows page codes in each language', () => {
    const text = {
      code: 'page.publish_not_allowed',
      message: 'Publisher access is required to publish.'
    };
    expect(translateServerText(text, 'pl')).toBe(
      'Publikowanie wymaga dostępu redakcji naczelnej lub administratora.'
    );
    expect(translateServerText(text, 'de')).toBe(
      'Zum Veröffentlichen ist eine Berechtigung der Chefredaktion oder der Administration erforderlich.'
    );
    expect(
      translateServerText(
        {
          code: 'page.unpublished_draft_retained',
          message:
            'This localized page is now a draft. Its public version was removed and the draft was retained. Navigation was not changed.'
        },
        'pl'
      )
    ).toBe(
      'Ta strona jest teraz wersją roboczą. Jej publiczna wersja została usunięta, a wersja robocza zachowana. Menu nie zostało zmienione.'
    );
    expect(
      translateServerText(
        {
          code: 'page.diagram_invalid',
          message: 'Mermaid diagram 1: Parse error on line 2',
          params: { detail: 'Parse error on line 2' }
        },
        'pl'
      )
    ).toBe('Nie można odczytać tego diagramu: Parse error on line 2.');
  });

  it('translates the confirmations the page writers send after saving or publishing', () => {
    const confirmations = [
      ['page.draft_saved', 'Draft saved.', 'Entwurf gespeichert.'],
      ['page.published', 'Page published.', 'Seite veröffentlicht.'],
      [
        'page.pair_drafts_saved',
        'Both drafts saved.',
        'Beide Entwürfe gespeichert.'
      ],
      [
        'page.pair_published',
        'Both pages published.',
        'Beide Seiten veröffentlicht.'
      ],
      [
        'page.pair_saved_selected_published',
        'Page pair saved and selected page published.',
        'Seitenpaar gespeichert und die ausgewählte Seite veröffentlicht.'
      ]
    ] as const;
    const writers = [
      'packages/cms-sveltekit/src/server/content/page-writer.ts',
      'packages/cms-sveltekit/src/server/content/page-pair-writer.ts'
    ]
      .map((path) => readFileSync(path, 'utf8'))
      .join('\n');
    for (const [code, message, german] of confirmations) {
      // The writer sends the code, so the editor can show it translated.
      expect(writers).toContain(`'${code}'`);
      expect(translateServerText({ code, message }, 'en')).toBe(message);
      expect(translateServerText({ code, message }, 'de')).toBe(german);
      expect(translateServerText({ code, message }, 'pl')).not.toBe(message);
    }
  });

  it('knows every page code the page writers send, in each language', () => {
    const codes = new Set<string>();
    for (const file of readdirSync(
      'packages/cms-sveltekit/src/server/content'
    )) {
      if (!file.endsWith('.ts')) continue;
      const source = readFileSync(
        `packages/cms-sveltekit/src/server/content/${file}`,
        'utf8'
      );
      for (const [, code] of source.matchAll(/code: '(page\.[a-z_]+)'/g)) {
        codes.add(code!);
      }
    }
    expect(codes.size).toBeGreaterThan(0);
    const missing = [...codes].filter(
      (code) =>
        serverTextCatalogue.en[code] === undefined ||
        serverTextCatalogue.pl[code] === undefined ||
        serverTextCatalogue.de[code] === undefined
    );
    expect(missing).toEqual([]);
  });

  it('knows every collection and record code the collection screens can show, in each language', () => {
    const sources = [
      ...readdirSync('packages/cms-sveltekit/src/server/collections').map(
        (file) => `packages/cms-sveltekit/src/server/collections/${file}`
      ),
      'packages/cms-sveltekit/src/server/records/store.ts'
    ].filter((file) => file.endsWith('.ts'));
    const codes = new Set<string>();
    for (const file of sources) {
      const source = readFileSync(file, 'utf8');
      for (const [, code] of source.matchAll(
        /'((?:collection|record)\.[a-z_]+)'/g
      )) {
        codes.add(code!);
      }
    }
    expect(codes.has('record.changed_elsewhere')).toBe(true);
    expect(codes.has('collection.slug_required')).toBe(true);
    const missing = [...codes].filter(
      (code) =>
        serverTextCatalogue.en[code] === undefined ||
        serverTextCatalogue.pl[code] === undefined ||
        serverTextCatalogue.de[code] === undefined
    );
    expect(missing).toEqual([]);
    expect(
      translateServerText(
        {
          code: 'collection.title_invalid',
          message: 'Give the item a title of at most 200 characters.',
          params: { maximum: 200 }
        },
        'de'
      )
    ).toBe('Geben Sie einen Titel mit höchstens 200 Zeichen ein.');
  });

  it('chooses Polish plural forms for page field lengths', () => {
    const at = (count: number) =>
      translateServerText(
        {
          code: 'page.field_too_short',
          message: 'Too short.',
          params: {
            label: 'Nagłówek strony',
            field: 'h1',
            count,
            minimum: count
          }
        },
        'pl'
      );
    expect(at(1)).toBe('Wpisz co najmniej 1 znak: Nagłówek strony.');
    expect(at(3)).toBe('Wpisz co najmniej 3 znaki: Nagłówek strony.');
    expect(at(12)).toBe('Wpisz co najmniej 12 znaków: Nagłówek strony.');
  });

  it('keeps a code whose wording needs no value translating on its own', () => {
    expect(
      translateServerText(
        {
          code: 'seo.invalid_indexing_state',
          message: 'Indexing state must be enabled or disabled.'
        },
        'de'
      )
    ).toBe('Wählen Sie aus, ob Suchmaschinen diese Website indexieren dürfen.');
    expect(
      translateServerText(
        { code: 'brand.unknown_locale', message: 'Only configured locales.' },
        'pl'
      )
    ).toBe('Opisy obrazów można zapisać tylko w językach tej witryny.');
  });
});

describe('reading code and params from a response body', () => {
  it('reads them at the top level and under an error object', () => {
    expect(
      serverTextParts({
        message: 'Words.',
        code: 'content.field_too_long',
        params: { label: 'Title', maximum: 200 }
      })
    ).toEqual({
      code: 'content.field_too_long',
      params: { label: 'Title', maximum: 200 }
    });
    expect(
      serverTextParts({
        error: { code: 'auth.INVALID_CODE', message: 'Invalid code' }
      })
    ).toEqual({ code: 'auth.INVALID_CODE' });
  });

  it('drops params that are not text or finite numbers', () => {
    expect(
      serverTextParts({
        code: 'content.x',
        params: { label: 'Title', nested: { a: 1 }, absent: null, list: [1] }
      })
    ).toEqual({ code: 'content.x', params: { label: 'Title' } });
    expect(serverTextParts({ message: 'Words.' })).toEqual({});
    expect(serverTextParts('Words.')).toEqual({});
    expect(serverTextParts(null)).toEqual({});
  });
});

describe('engine-default labels by id', () => {
  it('translates a label that still equals the engine default', () => {
    expect(
      translateDefaultLabel('theme.token.color_primary', 'Primary', 'pl')
    ).toBe('Podstawowy kolor');
    expect(
      translateDefaultLabel('theme.token.color_primary', 'Primary', 'de')
    ).toBe('Primärfarbe');
    expect(
      translateDefaultLabel('brand.role.public_logo', 'Public logo', 'pl')
    ).toBe('Logo publiczne');
    expect(
      translateDefaultLabel(
        'brand.role.public_logo_description',
        'The primary logo shown on the public website.',
        'de'
      )
    ).toBe('Das Hauptlogo, das auf der öffentlichen Website angezeigt wird.');
    expect(translateDefaultLabel('menu.area.footer', 'Footer menu', 'pl')).toBe(
      'Menu stopki'
    );
    expect(
      translateDefaultLabel('page.field.seoTitle', 'Search result title', 'pl')
    ).toBe('Tytuł w wynikach wyszukiwania');
    expect(translateDefaultLabel('page.field.h1', 'Page heading', 'de')).toBe(
      'Seitenüberschrift'
    );
    expect(translateDefaultLabel('revision.heading', 'Heading', 'pl')).toBe(
      'Nagłówek strony'
    );
    expect(translateDefaultLabel('revision.hero', 'Hero image', 'de')).toBe(
      'Titelbild'
    );
  });

  it('leaves a site-overridden label exactly as the site wrote it', () => {
    expect(
      translateDefaultLabel('theme.token.color_primary', 'Brand teal', 'pl')
    ).toBe('Brand teal');
    expect(
      translateDefaultLabel(
        'brand.role.public_logo',
        'Logo główne fundacji',
        'de'
      )
    ).toBe('Logo główne fundacji');
    expect(translateDefaultLabel('menu.area.primary', 'Nawigacja', 'de')).toBe(
      'Nawigacja'
    );
    // A structured-field change key carries the site's own field label.
    expect(
      translateDefaultLabel('revision.surface:promo:label', 'Promo label', 'pl')
    ).toBe('Promo label');
    expect(
      translateDefaultLabel('theme.token.site_accent', 'Accent', 'pl')
    ).toBe('Accent');
  });
});
