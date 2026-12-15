import { describe, expect, it } from 'vitest';
import type { PageContent } from '@carlinacms/core/content-types';
import {
  adminEditorHref,
  findTranslationTarget,
  frontendTranslationHref,
  isPairedFrontendTranslationView
} from '@carlinacms/sveltekit/editor/translation-view';
import {
  cloneTranslationBlockState,
  cloneTranslationFieldState
} from '@carlinacms/sveltekit/editor/translation-state';

const page = (values: Partial<PageContent>): PageContent => ({
  id: 'page',
  seedKey: 'page:test',
  pageGroupId: 'group',
  locale: 'en',
  slug: 'history',
  kind: 'history',
  status: 'draft',
  translationStatus: 'current',
  h1: 'History',
  introduction: 'Introduction',
  bodyHtml: '',
  seo: {
    title: 'History',
    description: 'Description',
    socialImageAlt: 'History'
  },
  updatedAt: '2026-07-14T00:00:00.000Z',
  lockVersion: 1,
  ...values
});

describe('frontend translation view', () => {
  const source = page({ id: 'source', locale: 'en', slug: 'history' });
  const target = page({
    id: 'target',
    locale: 'de',
    slug: 'geschichte',
    sourcePageId: source.id
  });

  it('resolves the target from either member of the pair', () => {
    expect(findTranslationTarget(source, target)?.id).toBe(target.id);
    expect(findTranslationTarget(target, source)?.id).toBe(target.id);
  });

  it('links directly to the visible paired workspace', () => {
    expect(frontendTranslationHref(target)).toBe(
      '/de/geschichte?edit=1&translate=1#translation-workspace'
    );
    expect(
      frontendTranslationHref(
        page({
          locale: 'de',
          slug: 'neuigkeit',
          kind: 'article',
          href: '/de/news/neuigkeit'
        })
      )
    ).toBe('/de/news/neuigkeit?edit=1&translate=1#translation-workspace');
    expect(
      frontendTranslationHref(
        page({
          locale: 'de',
          slug: 'neuigkeit',
          kind: 'article',
          href: '/de/blog/neuigkeit'
        })
      )
    ).toBe('/de/blog/neuigkeit?edit=1&translate=1#translation-workspace');
    expect(adminEditorHref(target, true)).toBe(
      '/admin/edit/de/geschichte?translation=1#translation-workspace'
    );
    expect(adminEditorHref(page({ locale: 'de', slug: '' }))).toBe(
      '/admin/edit/de/_home'
    );
  });

  it('activates only for an editable target with its source loaded', () => {
    expect(isPairedFrontendTranslationView(true, true, target, source)).toBe(
      true
    );
    expect(isPairedFrontendTranslationView(true, false, target, source)).toBe(
      false
    );
    expect(isPairedFrontendTranslationView(true, true, source, target)).toBe(
      false
    );
  });

  it('copies reactive proxy-shaped translation state without structuredClone', () => {
    const blockValue = new Proxy(
      { sourceBlockId: 'source-block', status: 'translated' as const },
      {}
    );
    const blockState = new Proxy({ targetBlock: blockValue }, {});
    const fieldValue = new Proxy(
      { sourceSnapshot: 'Previous', status: 'outdated' as const },
      {}
    );
    const fieldState = new Proxy({ h1: fieldValue }, {});

    expect(cloneTranslationBlockState(blockState)).toEqual({
      targetBlock: { sourceBlockId: 'source-block', status: 'translated' }
    });
    expect(cloneTranslationFieldState(fieldState)).toEqual({
      h1: { sourceSnapshot: 'Previous', status: 'outdated' }
    });
  });
});
