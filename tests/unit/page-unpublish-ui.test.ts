import { readFileSync } from 'node:fs';
import { compactCode } from '../helpers/source-contracts';
import { compile } from 'svelte/compiler';
import { describe, expect, it, vi } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';

const requireAdminMock = vi.hoisted(() =>
  vi.fn(() => ({
    user: { id: 'admin-1' },
    isAdmin: true
  }))
);
const requirePublisherMock = vi.hoisted(() =>
  vi.fn(() => ({
    user: { id: 'publisher-1' },
    isAdmin: false,
    canPublish: true
  }))
);
const requireEditorMock = vi.hoisted(() =>
  vi.fn(() => ({
    user: { id: 'editor-1' },
    isAdmin: false,
    canPublish: false
  }))
);
const getSiteLocaleMock = vi.hoisted(() =>
  vi.fn(async () => ({
    code: 'en'
  }))
);
const getPageMock = vi.hoisted(() =>
  vi.fn(async () => ({
    id: 'route-page'
  }))
);

vi.mock('@carlinacms/sveltekit/server/permissions', () => ({
  requireAdmin: requireAdminMock,
  requireEditor: requireEditorMock,
  requirePublisher: requirePublisherMock
}));
vi.mock('@carlinacms/sveltekit/server/locale', () => ({
  getSiteLocale: getSiteLocaleMock,
  getSiteLocales: vi.fn(),
  getSiteConfiguration: vi.fn()
}));
vi.mock('@carlinacms/sveltekit/server/content/repository', () => ({
  getPage: getPageMock,
  getAllPages: vi.fn(),
  getPageVariants: vi.fn()
}));

import {
  createAdminPageActions,
  createAdminPageEditorActions,
  createAdminRevisionActions
} from '@carlinacms/sveltekit/server/admin/pages';
import { stylesheet } from '../helpers/stylesheet';

const source = (relative: string) =>
  readFileSync(new URL(`../../${relative}`, import.meta.url), 'utf8');

describe('normal-page unpublish administration', () => {
  it('exposes only actions that SvelteKit accepts on one route', () => {
    const registry = { invoke: vi.fn() } as any;
    // SvelteKit refuses every submission when a default action is mixed with
    // named ones, which once broke saving and unpublishing in the full editor.
    for (const actions of [
      createAdminPageActions(registry),
      createAdminPageEditorActions(registry),
      createAdminRevisionActions(registry)
    ]) {
      const names = Object.keys(actions);
      expect(names.includes('default') && names.length > 1).toBe(false);
    }
    expect(Object.keys(createAdminPageEditorActions(registry)).sort()).toEqual([
      'cancelSchedule',
      'changeSlug',
      'save',
      'schedule',
      'unpublish'
    ]);
    expect(
      source('packages/cms-sveltekit/src/components/admin/PageEditor.svelte')
    ).toContain(
      "action={`/admin/edit/${page.locale}/${page.slug || '_home'}?/save`}"
    );
  });

  it('invokes page.unpublish through both named server actions', async () => {
    const invoke = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true as const,
        status: 200 as const,
        data: { pageId: 'page-1', status: 'draft', lockVersion: 8 }
      })
      .mockResolvedValueOnce({
        ok: true as const,
        status: 200 as const,
        data: { pageId: 'route-page', status: 'draft', lockVersion: 8 }
      });
    const registry = { invoke } as any;
    const listAction = createAdminPageActions(registry).unpublish;
    const editorAction = createAdminPageEditorActions(registry).unpublish;
    const request = (pageId: string) =>
      new Request('https://example.test/admin/pages', {
        method: 'POST',
        body: new URLSearchParams({ pageId, lockVersion: '7' })
      });
    const event = (pageId: string) => ({
      request: request(pageId),
      locals: {} as App.Locals,
      getClientAddress: () => '127.0.0.1'
    });

    await expect(listAction(event('page-1'))).resolves.toMatchObject({
      success: true,
      pageId: 'page-1',
      lockVersion: 8,
      unpublished: true
    });
    await expect(
      editorAction({
        ...event('route-page'),
        params: { locale: 'pl', slug: '_home' }
      })
    ).resolves.toMatchObject({
      success: true,
      pageId: 'route-page',
      lockVersion: 8,
      unpublished: true
    });

    expect(requirePublisherMock).toHaveBeenCalledTimes(2);
    expect(requireAdminMock).not.toHaveBeenCalled();
    expect(invoke).toHaveBeenNthCalledWith(
      1,
      'page.unpublish',
      { pageId: 'page-1', lockVersion: 7 },
      expect.objectContaining({
        surface: 'admin',
        principal: expect.objectContaining({
          kind: 'staff',
          userId: 'publisher-1',
          isAdmin: false,
          canPublish: true
        })
      })
    );
    expect(invoke).toHaveBeenNthCalledWith(
      2,
      'page.unpublish',
      { pageId: 'route-page', lockVersion: 7 },
      expect.objectContaining({ surface: 'admin' })
    );
    expect(getSiteLocaleMock).toHaveBeenCalledWith('pl', {
      includeDrafts: true
    });
    expect(getPageMock).toHaveBeenCalledWith('pl', { slug: '' }, true);
  });

  it('passes conflicts and operation errors through the named action', async () => {
    const invoke = vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      message:
        'This page changed elsewhere. Read it again before unpublishing.',
      details: { currentLockVersion: 9 }
    }));
    const action = createAdminPageActions({ invoke } as any).unpublish;
    const result = await action({
      request: new Request('https://example.test/admin/pages', {
        method: 'POST',
        body: new URLSearchParams({ pageId: 'page-1', lockVersion: '7' })
      }),
      locals: {} as App.Locals,
      getClientAddress: () => '127.0.0.1'
    });

    expect(result).toMatchObject({
      status: 409,
      data: {
        success: false,
        message: expect.stringContaining('changed elsewhere'),
        details: { currentLockVersion: 9 }
      }
    });
  });

  it('rejects an editor route/page mismatch before invoking the operation', async () => {
    const invoke = vi.fn();
    const action = createAdminPageEditorActions({ invoke } as any).unpublish;
    const result = await action({
      request: new Request('https://example.test/admin/edit/pl/_home', {
        method: 'POST',
        body: new URLSearchParams({
          pageId: 'not-the-route-page',
          lockVersion: '7'
        })
      }),
      locals: {} as App.Locals,
      params: { locale: 'pl', slug: '_home' },
      getClientAddress: () => '127.0.0.1'
    });

    expect(result).toMatchObject({
      status: 400,
      data: {
        success: false,
        message: 'The submitted page id does not match the page being edited.'
      }
    });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('passes an editor lock conflict through without changing the route contract', async () => {
    const invoke = vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      message:
        'This page changed elsewhere. Read it again before unpublishing.',
      details: { currentLockVersion: 9 }
    }));
    const action = createAdminPageEditorActions({ invoke } as any).unpublish;
    const result = await action({
      request: new Request('https://example.test/admin/edit/pl/_home', {
        method: 'POST',
        body: new URLSearchParams({ pageId: 'route-page', lockVersion: '7' })
      }),
      locals: {} as App.Locals,
      params: { locale: 'pl', slug: '_home' },
      getClientAddress: () => '127.0.0.1'
    });

    expect(result).toMatchObject({
      status: 409,
      data: {
        success: false,
        message: expect.stringContaining('changed elsewhere'),
        details: { currentLockVersion: 9 },
        conflict: true,
        lockVersion: 9
      }
    });
    expect(invoke).toHaveBeenCalledWith(
      'page.unpublish',
      { pageId: 'route-page', lockVersion: 7 },
      expect.objectContaining({ surface: 'admin' })
    );
  });

  it('registers both normal-page unpublish UI action surfaces', () => {
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [coreCmsModule]
    });

    expect(registry.getOperation('page.unpublish')).toMatchObject({
      kind: 'command',
      adapters: {
        rest: {
          method: 'POST',
          path: '/api/v1/pages/{id}/unpublish',
          operationId: 'unpublishPage'
        },
        mcp: { name: 'unpublish_page' },
        ui: {
          actions: ['admin.pages#unpublish', 'admin.page-editor#unpublish']
        }
      }
    });
  });

  it('keeps the unpublish actions publisher-gated and lifecycle-operation based', () => {
    const server = source('packages/cms-sveltekit/src/server/admin/pages.ts');
    const list = source(
      'packages/cms-sveltekit/src/components/admin/AdminPages.svelte'
    );
    const editor = source(
      'packages/cms-sveltekit/src/components/admin/PageEditor.svelte'
    );
    const adminCss = stylesheet(
      'packages/cms-sveltekit/src/components/admin/admin-profile.css'
    );

    expect(() => compile(list, { generate: 'server' })).not.toThrow();
    expect(() => compile(editor, { generate: 'server' })).not.toThrow();
    expect(server.match(/invoke\(\s*'page\.unpublish'/g)).toHaveLength(2);
    // The two unpublish actions and the address and schedule actions.
    expect(
      server.match(/const access = requirePublisher\(event\.locals\);/g)
    ).toHaveLength(5);
    expect(server).toContain(
      'operationContextFromEditor(access, event.getClientAddress())'
    );
    expect(server).toContain(
      'getSiteLocale(event.params.locale, { includeDrafts: true })'
    );
    expect(server).toContain(
      "event.params.slug === '_home' ? '' : event.params.slug"
    );
    expect(compactCode(server)).toContain(
      compactCode('getPage(event.params.locale, { slug }, true)')
    );
    expect(server).toContain('postedPageId !== current.id');
    expect(list).toContain(
      '(data.canPublish ?? data.isAdmin) && source.isLive'
    );
    expect(list).toContain(
      '(data.canPublish ?? data.isAdmin) && target.isLive'
    );
    expect(list).toContain("pageEditor('unpublishConfirm'");
    expect(list).toContain("href={cmsPath('/admin/navigation')}");
    // The editor's unpublish behaviour (blocked while edits are unsaved, in
    // flight or in conflict; the version and live state it adopts) is
    // exercised in page-editor-lifecycle.test.ts.
    expect(editor).toContain('mayPublish && session.isLive');
    expect(editor).toContain('formaction="?/unpublish"');
    expect(editor).toContain('novalidate');
    const pageEditorTextSource = source(
      'packages/cms-sveltekit/src/components/admin/page-editor.text.ts'
    );
    expect(pageEditorTextSource).toContain('The published page is removed');
    expect(pageEditorTextSource).toContain('the draft is kept');
    expect(pageEditorTextSource).toContain('Menus are changed separately');
    expect(pageEditorTextSource).toContain(
      'This affects only this language: {language}.'
    );
    expect(adminCss).toContain('.button-danger');

    const unpublishBlocks = [
      ...server.matchAll(
        /^ {4}unpublish: async[\s\S]*?(?=^ {4}unpublish: async|^ {2}\};)/gm
      )
    ].map((match) => match[0]);
    expect(unpublishBlocks).toHaveLength(2);
    for (const block of unpublishBlocks) {
      expect(block).not.toContain('db');
      expect(block).not.toContain('pages');
      expect(block).toContain("'page.unpublish'");
      expect(block).toContain('requirePublisher(event.locals)');
      expect(block).not.toContain('requireAdmin(event.locals)');
    }
  });
});
