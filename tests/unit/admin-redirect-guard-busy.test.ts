import { describe, expect, it, vi } from 'vitest';

const requireAdminMock = vi.hoisted(() =>
  vi.fn(() => ({ user: { id: 'admin-1' }, isAdmin: true }))
);
const requireEditorMock = vi.hoisted(() =>
  vi.fn(() => ({ user: { id: 'editor-1' }, isAdmin: false }))
);
const requirePublisherMock = vi.hoisted(() =>
  vi.fn(() => ({
    user: { id: 'publisher-1' },
    isAdmin: false,
    canPublish: true
  }))
);
const getSiteLocaleMock = vi.hoisted(() => vi.fn(async () => ({ code: 'pl' })));
const getPageMock = vi.hoisted(() => vi.fn(async () => ({ id: 'route-page' })));

vi.mock('@carlinacms/sveltekit/server/db', () => ({ db: null, pool: null }));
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
  createAdminPageDraftHandler,
  createAdminPageEditorActions
} from '@carlinacms/sveltekit/server/admin/pages';
import { REDIRECT_GUARD_BUSY_MESSAGE } from '@carlinacms/sveltekit/server/admin/guard-busy';
import { NamedLockTimeoutError } from '@carlinacms/sveltekit/server/db/named-lock';

// Another transaction holding the redirect guard makes publication, address
// changes and redirect writes wait; when the guard's own timeout ends that
// wait, the admin must answer a retryable 503 in the shape its screen or JSON
// handler already reads, not an unhandled 500. The API envelope maps the same
// exception itself and is not exercised here.

const guardTimeout = () =>
  new NamedLockTimeoutError('carlinacms:redirects:guard');

describe('the admin answer when the redirect guard times out', () => {
  it('answers a form action with a retryable 503 and its usual fields', async () => {
    const invoke = vi.fn().mockRejectedValue(guardTimeout());
    const action = createAdminPageEditorActions({ invoke } as never).changeSlug;
    const result = await action({
      request: new Request('https://example.test/admin/edit/pl/old', {
        method: 'POST',
        body: new URLSearchParams({
          pageId: 'route-page',
          lockVersion: '7',
          slug: 'new-slug'
        })
      }),
      locals: {} as App.Locals,
      params: { locale: 'pl', slug: 'old' },
      getClientAddress: () => '127.0.0.1'
    });

    expect(result).toMatchObject({
      status: 503,
      data: {
        publishing: 'changeSlug',
        success: false,
        code: 'busy',
        message: REDIRECT_GUARD_BUSY_MESSAGE
      }
    });
    expect(invoke).toHaveBeenCalledWith(
      'page.change-slug',
      expect.objectContaining({ pageId: 'route-page', slug: 'new-slug' }),
      expect.anything()
    );
  });

  it('answers an admin JSON publication with a retryable 503', async () => {
    const invoke = vi.fn().mockRejectedValue(guardTimeout());
    const handler = createAdminPageDraftHandler({ invoke } as never);
    const response = await handler({
      params: { id: 'page-1' },
      request: new Request('https://example.test/api/admin/pages/page-1', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ intent: 'publish', lockVersion: 7 })
      }),
      locals: {} as App.Locals,
      getClientAddress: () => '127.0.0.1'
    });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      code: 'busy',
      message: REDIRECT_GUARD_BUSY_MESSAGE
    });
  });

  it('leaves a timeout on another lock unhandled', async () => {
    const invoke = vi
      .fn()
      .mockRejectedValue(new NamedLockTimeoutError('carlinacms:other:guard'));
    const handler = createAdminPageDraftHandler({ invoke } as never);
    await expect(
      handler({
        params: { id: 'page-1' },
        request: new Request('https://example.test/api/admin/pages/page-1', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ intent: 'publish', lockVersion: 7 })
        }),
        locals: {} as App.Locals,
        getClientAddress: () => '127.0.0.1'
      })
    ).rejects.toBeInstanceOf(NamedLockTimeoutError);
  });

  it('keeps validation results unchanged', async () => {
    const invoke = vi.fn();
    const action = createAdminPageEditorActions({ invoke } as never).changeSlug;
    const result = await action({
      request: new Request('https://example.test/admin/edit/pl/old', {
        method: 'POST',
        body: new URLSearchParams({ pageId: 'route-page', slug: 'new-slug' })
      }),
      locals: {} as App.Locals,
      params: { locale: 'pl', slug: 'old' },
      getClientAddress: () => '127.0.0.1'
    });
    expect(result).toMatchObject({
      status: 400,
      data: {
        publishing: 'changeSlug',
        success: false,
        code: 'page.lock_version_required'
      }
    });
    expect(invoke).not.toHaveBeenCalled();
  });
});
