import { describe, expect, it } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  type CmsModule
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { validatePageEditorProfileDefinition } from '@carlinacms/core/page-editor-profile';
import {
  creatablePageKinds,
  isCreatablePageKind,
  moduleOwnedPageKinds
} from '@carlinacms/sveltekit/server/content/page-kinds';
import {
  maximumScheduleLeadMs,
  minimumScheduleLeadMs,
  parsePublishAt
} from '@carlinacms/sveltekit/server/content/page-schedule-service';

const profile = (
  id: string,
  pageKinds: string[],
  extra: Record<string, unknown> = {}
) => ({
  id: `site.${id}`,
  moduleId: 'site',
  label: `${id} editor`,
  description: `The ${id} layout.`,
  appliesTo: { contentTypeId: 'page', pageKinds },
  ...extra
});

const siteModule = {
  id: 'site',
  label: 'Site',
  version: '1.0.0',
  engineVersion: `^${CMS_ENGINE_VERSION}`,
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  contentTypes: [
    {
      id: 'event',
      moduleId: 'site',
      label: 'Event',
      description: 'A dated event page.'
    }
  ],
  pageEditorProfiles: [
    profile('feature', ['feature'], {
      creation: {
        label: 'Feature',
        labels: { de: 'Funktion', pl: 'Funkcja' },
        description: 'Cards below the copy.'
      }
    }),
    profile('legal', ['legal']),
    profile('home', ['home']),
    profile('event', ['event'])
  ]
} as unknown as CmsModule;

const registry = createCmsRegistry({
  engineVersion: CMS_ENGINE_VERSION,
  modules: [coreCmsModule, siteModule]
});

describe('page kinds offered at creation', () => {
  it('offers the standard page first, then declared kinds', () => {
    expect(creatablePageKinds(registry)).toEqual([
      { kind: 'standard' },
      {
        kind: 'feature',
        label: 'Feature',
        labels: { de: 'Funktion', pl: 'Funkcja' },
        description: 'Cards below the copy.'
      }
    ]);
  });

  it('offers only named kinds, never the home page or a module content type', () => {
    for (const kind of ['home', 'event', 'legal', 'unknown'])
      expect(isCreatablePageKind(registry, kind)).toBe(false);
  });

  it('leaves to a module only the kinds it routes itself', () => {
    const owned = moduleOwnedPageKinds({
      contentTypes: [
        { id: 'page', moduleId: 'core', label: 'Page', localized: true },
        {
          id: 'article',
          moduleId: 'news',
          label: 'Article',
          localized: true,
          routeContributionId: 'news.route.article'
        },
        {
          id: 'contact',
          moduleId: 'contact',
          label: 'Contact',
          localized: true
        }
      ]
    });
    expect([...owned]).toEqual(['article']);
  });

  it('validates the creation option of a profile', () => {
    expect(() =>
      validatePageEditorProfileDefinition(
        profile('blank', ['blank'], { creation: { label: ' ' } }) as never
      )
    ).toThrow(/invalid creation label/u);
    expect(() =>
      validatePageEditorProfileDefinition(
        profile('off', ['off'], { creation: false }) as never
      )
    ).toThrow(/invalid creation label/u);
    expect(() =>
      validatePageEditorProfileDefinition(
        profile('ok', ['ok'], { creation: { label: 'OK' } }) as never
      )
    ).not.toThrow();
    for (const labels of [{ de: ' ' }, { German: 'Überschrift' }, { de: 1 }])
      expect(() =>
        validatePageEditorProfileDefinition(
          profile('labels', ['labels'], {
            creation: { label: 'Labels', labels }
          }) as never
        )
      ).toThrow(/invalid creation label/u);
    // A kind offered at creation must be one the creation API accepts.
    for (const kind of ['campaign.v2', `k${'x'.repeat(32)}`])
      expect(() =>
        validatePageEditorProfileDefinition(
          profile('kinds', [kind], { creation: { label: 'Kind' } }) as never
        )
      ).toThrow(/hyphenated identifier/u);
  });
});

describe('scheduled publication time', () => {
  const now = Date.parse('2026-06-01T12:00:00Z');

  it('accepts an offset time between one minute and two years ahead', () => {
    expect(
      parsePublishAt('2026-06-01T15:00:00+02:00', now)?.toISOString()
    ).toBe('2026-06-01T13:00:00.000Z');
    const at = new Date(now + minimumScheduleLeadMs + 1_000).toISOString();
    expect(parsePublishAt(at, now)?.toISOString()).toBe(at);
    expect(
      parsePublishAt(new Date(now + maximumScheduleLeadMs).toISOString(), now)
    ).toBeInstanceOf(Date);
  });

  it('refuses the past, the next minute, the far future and nonsense', () => {
    for (const value of [
      new Date(now - 1_000).toISOString(),
      new Date(now + 30_000).toISOString(),
      new Date(now + maximumScheduleLeadMs + 60_000).toISOString(),
      'tomorrow',
      42,
      // No offset: it would be read in the server's time zone.
      '2026-06-01T15:00',
      '2026-06-01T15:00:00',
      // Impossible dates are not rolled over into the next month.
      '2026-02-31T15:00:00Z',
      '2026-06-01T24:00:00Z'
    ])
      expect(parsePublishAt(value, now)).toBeUndefined();
  });
});
