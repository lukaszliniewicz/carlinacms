import { describe, expect, it } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { documentationCmsModule } from '@carlinacms/module-documentation/definition';
import {
  buildDocumentationNavigation,
  documentationBreadcrumbs,
  documentationReadingOrder,
  searchDocumentationRecords,
  visibleDocumentationTree
} from '@carlinacms/module-documentation/navigation';
import {
  decorateDocumentationHeadings,
  documentationPlainText
} from '@carlinacms/module-documentation/outline';
import {
  documentationIndexPath,
  documentationPagePath,
  normalizeDocumentationSegments,
  normalizeDocumentationSlug
} from '@carlinacms/module-documentation/paths';
import { fallbackDocumentationLocaleMessages } from '@carlinacms/module-documentation/messages';
import {
  buildDocumentationIndexSeoPage,
  decorateDocumentationPage
} from '@carlinacms/module-documentation/seo';
import { searchDocumentationInputSchema } from '@carlinacms/module-documentation/server/contracts';
import { documentationLocaleReadinessFromRecords } from '@carlinacms/module-documentation/server/runtime';
import type { DocumentationRecord } from '@carlinacms/module-documentation/types';

function record(options: {
  id: string;
  slug: string;
  title: string;
  parent?: string;
  order?: number;
  hidden?: boolean;
  body?: string;
  excluded?: boolean;
}): DocumentationRecord {
  return {
    page: {
      id: `page-${options.id}`,
      seedKey: `documentation:${options.id}`,
      pageGroupId: options.id,
      locale: 'en',
      slug: options.slug,
      kind: 'documentation',
      status: 'published',
      translationStatus: 'current',
      h1: options.title,
      introduction: `${options.title} introduction`,
      bodyHtml: options.body ?? '',
      seo: {
        title: options.title,
        description: `${options.title} description`,
        socialImageAlt: '',
        excludeFromSearch: options.excluded
      },
      updatedAt: '2026-08-02T00:00:00.000Z',
      lockVersion: 1
    },
    metadata: {
      pageGroupId: options.id,
      parentPageGroupId: options.parent,
      sortOrder: options.order ?? 0,
      navigationHidden: options.hidden ?? false,
      audiences: [],
      relatedTools: [],
      lockVersion: 1
    }
  };
}

describe('Documentation module', () => {
  it('accepts numeric REST search limits from URL query parameters', () => {
    expect(
      searchDocumentationInputSchema.parse({
        locale: 'en',
        query: 'voice',
        limit: '10'
      })
    ).toEqual({ locale: 'en', query: 'voice', limit: 10 });
  });

  it('blocks locale readiness for missing, stale, or unreviewed guides', () => {
    const sourceA = record({ id: 'a', slug: 'a', title: 'A' });
    const sourceB = record({ id: 'b', slug: 'b', title: 'B' });
    const targetA: DocumentationRecord = {
      ...sourceA,
      page: {
        ...sourceA.page,
        id: 'page-a-pl',
        locale: 'pl',
        slug: 'a-pl',
        sourcePageId: sourceA.page.id,
        translationStatus: 'current',
        needsReview: false
      }
    };
    const targetB: DocumentationRecord = {
      ...sourceB,
      page: {
        ...sourceB.page,
        id: 'page-b-pl',
        locale: 'pl',
        slug: 'b-pl',
        sourcePageId: sourceB.page.id,
        translationStatus: 'outdated',
        needsReview: true
      }
    };
    expect(
      documentationLocaleReadinessFromRecords(
        [sourceA, sourceB, targetA, targetB],
        'pl',
        'en'
      )
    ).toMatchObject({
      blocking: true,
      missing: ['documentationPages'],
      coverage: {
        available: 1,
        published: 2,
        expected: 2,
        missingPageGroupIds: [],
        stalePageGroupIds: ['b'],
        unreviewedPageGroupIds: []
      }
    });
    expect(
      documentationLocaleReadinessFromRecords(
        [sourceA, sourceB, targetA],
        'pl',
        'en'
      )
    ).toMatchObject({
      blocking: true,
      coverage: {
        available: 1,
        published: 1,
        missingPageGroupIds: ['b']
      }
    });
  });

  it('owns content, operations, MCP adapters, and extension points', () => {
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [coreCmsModule, documentationCmsModule]
    });
    expect(registry.getContentType('documentation')?.moduleId).toBe(
      'documentation'
    );
    expect(
      registry.operations
        .filter((operation) => operation.moduleId === 'documentation')
        .map((operation) => operation.id)
    ).toEqual([
      'documentation.page.list',
      'documentation.page.read',
      'documentation.search',
      'documentation.page.create',
      'documentation.page.update-metadata',
      'documentation.configuration.update'
    ]);
    expect(
      registry
        .getContributions('public-route')
        .filter((item) => item.moduleId === 'documentation')
    ).toHaveLength(2);
    expect(
      documentationCmsModule.operations.every((operation) =>
        Boolean(operation.adapters?.mcp)
      )
    ).toBe(true);
  });

  it('normalizes index and arbitrarily deep localized page paths', () => {
    expect(normalizeDocumentationSlug('Product Docs')).toBe('docs');
    expect(documentationIndexPath('pl', 'pomoc')).toBe('/pl/pomoc');
    expect(
      documentationPagePath('en', ['create', 'audio-books', 'export'], 'manual')
    ).toBe('/en/manual/create/audio-books/export');
    expect(normalizeDocumentationSegments('%not-encoded')).toEqual([
      '__invalid_encoded_segment__'
    ]);
  });

  it('decodes safe entities without throwing on invalid code points', () => {
    expect(
      documentationPlainText('<p>Safe &#x1f44b; invalid &#999999999999;</p>')
    ).toBe('Safe 👋 invalid');
  });

  it('builds stable ordered hierarchy, breadcrumbs, and reading order', () => {
    const records = [
      record({ id: 'workflow', slug: 'workflow', title: 'Workflow' }),
      record({
        id: 'export',
        slug: 'export',
        title: 'Export',
        parent: 'workflow',
        order: 20
      }),
      record({
        id: 'prepare',
        slug: 'prepare',
        title: 'Prepare',
        parent: 'workflow',
        order: 10
      }),
      record({
        id: 'internal',
        slug: 'internal',
        title: 'Internal',
        hidden: true,
        order: 30
      }),
      record({
        id: 'public-child',
        slug: 'public-child',
        title: 'Public child',
        parent: 'internal'
      })
    ];
    const navigation = buildDocumentationNavigation(records, 'docs');
    expect(navigation.tree.map((node) => node.title)).toEqual([
      'Workflow',
      'Internal'
    ]);
    expect(navigation.tree[0].children.map((node) => node.title)).toEqual([
      'Prepare',
      'Export'
    ]);
    expect(navigation.byPageGroupId.get('export')?.href).toBe(
      '/en/docs/workflow/export'
    );
    expect(
      documentationBreadcrumbs(navigation, 'export', 'Documentation', 'docs')
    ).toEqual([
      { name: 'Documentation', path: '/en/docs' },
      { name: 'Workflow', path: '/en/docs/workflow' },
      { name: 'Export', path: '/en/docs/workflow/export' }
    ]);
    expect(
      documentationReadingOrder(navigation.tree).map((node) => node.pageGroupId)
    ).toEqual(['workflow', 'prepare', 'export', 'public-child']);
    expect(
      visibleDocumentationTree(navigation.tree).map((node) => node.pageGroupId)
    ).toEqual(['workflow', 'public-child']);
  });

  it('reports orphaned and cyclic hierarchy instead of routing it', () => {
    const orphaned = buildDocumentationNavigation([
      record({
        id: 'orphan',
        slug: 'orphan',
        title: 'Orphan',
        parent: 'missing'
      })
    ]);
    expect(orphaned.orphanPageGroupIds).toEqual(['orphan']);
    expect(orphaned.routablePageGroupIds).toEqual([]);
    expect(orphaned.tree).toEqual([]);
    expect(orphaned.flat.map((node) => node.pageGroupId)).toEqual(['orphan']);
    expect(
      searchDocumentationRecords(
        [
          record({
            id: 'orphan',
            slug: 'orphan',
            title: 'Orphan',
            parent: 'missing',
            body: '<p>Unroutable result</p>'
          })
        ],
        'unroutable'
      )
    ).toEqual([]);

    const cyclic = buildDocumentationNavigation([
      record({ id: 'one', slug: 'one', title: 'One', parent: 'two' }),
      record({ id: 'two', slug: 'two', title: 'Two', parent: 'one' })
    ]);
    expect(cyclic.cyclePageGroupIds).toEqual(['one', 'two']);
    expect(cyclic.tree).toEqual([]);
    expect(cyclic.flat.map((node) => node.pageGroupId).sort()).toEqual([
      'one',
      'two'
    ]);
  });

  it('adds deterministic unique H2/H3 fragment IDs without adding H1', () => {
    const result = decorateDocumentationHeadings(
      '<h2 data-block-id="intro">Getting started</h2>' +
        '<p>Text</p><h3>Details</h3><h2>Getting started</h2>'
    );
    expect(result.headings).toEqual([
      { id: 'intro', level: 2, text: 'Getting started' },
      { id: 'details', level: 3, text: 'Details' },
      { id: 'getting-started', level: 2, text: 'Getting started' }
    ]);
    expect(result.bodyHtml).toContain('id="intro"');
    expect(result.bodyHtml).toContain('id="details"');
    expect(result.bodyHtml).not.toContain('<h1');
  });

  it('weights titles, excludes hidden search metadata, and localizes UI copy', () => {
    const records = [
      record({
        id: 'audio',
        slug: 'audio',
        title: 'Audiobook workflow',
        body: '<p>Generate speech and export audio.</p>'
      }),
      record({
        id: 'excluded',
        slug: 'secret',
        title: 'Secret audiobook notes',
        excluded: true
      })
    ];
    expect(searchDocumentationRecords(records, 'audiobook')).toMatchObject([
      {
        pageGroupId: 'audio',
        href: '/en/docs/audio'
      }
    ]);
    expect(searchDocumentationRecords(records, 'secret')).toEqual([]);
    expect(fallbackDocumentationLocaleMessages('pl').documentation).toBe(
      'Dokumentacja'
    );
  });

  it('projects a localized index through the shared SEO pipeline', () => {
    const messages = fallbackDocumentationLocaleMessages('pl');
    const page = buildDocumentationIndexSeoPage({
      locale: 'pl',
      slug: 'pomoc',
      messages,
      updatedAt: '2026-08-02T00:00:00.000Z'
    });
    expect(page).toMatchObject({
      href: '/pl/pomoc',
      kind: 'documentation-index',
      h1: 'Dokumentacja',
      seo: {
        description: messages.documentationIntroduction,
        structuredData: {
          type: 'CollectionPage',
          mainEntityOfPage: true
        }
      }
    });
  });

  it('keeps page and documentation hierarchy locks distinct', () => {
    const source = record({
      id: 'locks',
      slug: 'locks',
      title: 'Lock handling'
    });
    source.page.lockVersion = 7;
    source.metadata.lockVersion = 3;
    source.metadata.updatedAt = '2026-08-01T00:00:00.000Z';

    const page = decorateDocumentationPage(
      source.page,
      source.metadata,
      { enabled: true, slug: 'docs' },
      [
        { name: 'Documentation', path: '/en/docs' },
        { name: 'Lock handling', path: '/en/docs/locks' }
      ],
      fallbackDocumentationLocaleMessages('en')
    );

    expect(page.lockVersion).toBe(7);
    expect(page.documentationLockVersion).toBe(3);
    expect(page.documentationMetadata).toBe(source.metadata);
    expect(page.updatedAt).toBe(source.page.updatedAt);
  });
});
