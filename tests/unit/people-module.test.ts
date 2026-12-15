import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  registeredMessageKeys
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { peopleCmsModule } from '@carlinacms/module-people/definition';
import {
  peopleDirectoryBlock,
  peopleDirectoryBlockMarkup
} from '@carlinacms/module-people/blocks';
import { peopleLocaleMessageKeys } from '@carlinacms/module-people/messages';
import { createPublicPeopleQuery } from '@carlinacms/module-people/server/public';
import { createPeopleApplicationRuntime } from '@carlinacms/module-people/server/runtime';
import {
  noPeopleApplicationRuntime,
  noPeopleCmsRegistry,
  noPeopleOperationRegistry
} from '../fixtures/no-people/application';

const person = {
  id: 'person-en',
  translationGroupId: 'person',
  locale: 'en',
  name: 'Example Person',
  summary: 'Summary',
  biographyHtml: '<p>Biography</p>',
  image: '/media/person',
  imageWidth: 150,
  imageHeight: 150,
  alt: 'Example Person',
  order: 0,
  status: 'published' as const
};

describe('People managed-collection module', () => {
  it('owns its registered content, block, operations, and extension points', () => {
    const coreRegistry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [coreCmsModule]
    });
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [coreCmsModule, peopleCmsModule]
    });

    expect(registry.getContentType('person')).toMatchObject({
      moduleId: 'people',
      localized: true,
      translationReadiness: 'required'
    });
    expect(registry.getBlock('people.directory')).toEqual(
      expect.objectContaining({
        moduleId: 'people',
        kind: 'team',
        managed: true,
        adminPath: '/admin/team'
      })
    );
    expect(registry.getBlockByKind('team')?.id).toBe('people.directory');
    expect(registry.getContributions('managed-block')).toHaveLength(1);
    expect(registry.getContributions('media-usage')).toHaveLength(1);
    expect(registry.getContributions('locale-readiness')).toHaveLength(1);
    expect(registry.getContributions('admin-navigation')).toHaveLength(1);
    expect(new Set(registeredMessageKeys(registry))).toEqual(
      new Set([
        ...registeredMessageKeys(coreRegistry),
        ...peopleLocaleMessageKeys
      ])
    );
    expect(
      registry.operations
        .filter((operation) => operation.moduleId === 'people')
        .every((operation) => operation.policy && operation.adapters)
    ).toBe(true);
  });

  it('renders the legacy Team block through the registered People definition', () => {
    expect(peopleDirectoryBlock.kind).toBe('team');
    expect(peopleDirectoryBlockMarkup('en')).toContain(
      'data-content-block="team"'
    );
    expect(peopleDirectoryBlockMarkup('de')).toContain('Teamverzeichnis');
  });

  it('exposes a site-independent public query contract', async () => {
    const editorialPerson = {
      ...person,
      sourceMemberId: 'person-source',
      creditPending: true,
      needsReview: true,
      translationStatus: 'needs_review' as const,
      sourceContentHash: 'private-hash',
      sourceSnapshot: {
        name: 'Old name',
        summary: 'Old summary',
        biographyHtml: '<p>Old biography</p>',
        portraitAlt: 'Old alternative text'
      },
      portraitMediaId: 'portrait',
      lockVersion: 4
    };
    const query = createPublicPeopleQuery({
      fallback: (locale) => (locale === 'en' ? [editorialPerson] : [])
    });
    const {
      sourceMemberId: _sourceMemberId,
      creditPending: _creditPending,
      needsReview: _needsReview,
      translationStatus: _translationStatus,
      sourceContentHash: _sourceContentHash,
      sourceSnapshot: _sourceSnapshot,
      portraitMediaId: _portraitMediaId,
      lockVersion: _lockVersion,
      status: _status,
      ...publicPerson
    } = editorialPerson;

    await expect(query.list('en')).resolves.toEqual([publicPerson]);
    await expect(
      query.list('en', {
        includeDrafts: true
      })
    ).resolves.toEqual([editorialPerson]);
    await expect(query.list('fr')).resolves.toEqual([]);
  });

  it('keeps editorial indicators out of the public directory component', () => {
    const source = readFileSync(
      new URL(
        '../../packages/modules/people/src/components/PeopleDirectory.svelte',
        import.meta.url
      ),
      'utf8'
    );
    expect(source).not.toContain('member.needsReview');
    expect(source).not.toContain('member.creditPending');
    expect(source).not.toContain('translationAwaitingReview');
  });

  it('loads a managed directory without knowing about an installation homepage', async () => {
    const query = {
      list: vi.fn(async () => [person])
    };
    const runtime = createPeopleApplicationRuntime(query);
    const page = {
      id: 'team-page',
      seedKey: 'page:team',
      pageGroupId: 'team-page',
      locale: 'en',
      slug: 'team',
      kind: 'standard',
      status: 'published' as const,
      translationStatus: 'current' as const,
      h1: 'Team',
      introduction: 'People',
      bodyHtml: peopleDirectoryBlockMarkup('en'),
      seo: {
        title: 'Team',
        description: 'People',
        socialImageAlt: 'Team'
      },
      updatedAt: '2026-07-24T00:00:00.000Z',
      lockVersion: 1
    };

    const data = await runtime.resolvePageData?.({
      page,
      editMode: false,
      primaryLocale: 'en'
    });
    expect(data).toMatchObject({
      managedBlock: { kind: 'team' },
      members: [person]
    });
    expect(query.list).toHaveBeenCalledWith('en', {
      includeDrafts: false
    });
  });

  it('keeps News operational when People is not selected', async () => {
    expect(noPeopleCmsRegistry.modules.map((module) => module.id)).toEqual([
      'core',
      'news'
    ]);
    expect(noPeopleCmsRegistry.getContentType('person')).toBeUndefined();
    expect(
      noPeopleCmsRegistry.blocks.every((block) => block.moduleId === 'core')
    ).toBe(true);
    expect(noPeopleCmsRegistry.getBlock('people.directory')).toBeUndefined();
    expect(
      noPeopleOperationRegistry.operations.some(
        ({ definition }) => definition.moduleId === 'people'
      )
    ).toBe(false);
    expect(
      noPeopleApplicationRuntime.modules.map((module) => module.moduleId)
    ).toEqual(['news']);
    expect(await noPeopleApplicationRuntime.mediaUsages('portrait')).toEqual(
      []
    );
    expect(
      await noPeopleApplicationRuntime.resolvePageModules({
        page: {
          id: 'page',
          seedKey: 'page',
          pageGroupId: 'page',
          locale: 'en',
          slug: 'page',
          kind: 'standard',
          status: 'published',
          translationStatus: 'current',
          h1: 'Page',
          introduction: 'Page',
          bodyHtml: '<p>Page</p>',
          seo: {
            title: 'Page',
            description: 'Page',
            socialImageAlt: 'Page'
          },
          updatedAt: '2026-07-24T00:00:00.000Z',
          lockVersion: 1
        },
        editMode: false
      })
    ).toEqual({});
  });
});
