import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireAdminMock = vi.hoisted(() =>
  vi.fn(() => ({
    user: { id: 'admin-1' },
    isAdmin: true
  }))
);
const requireEditorMock = vi.hoisted(() =>
  vi.fn(() => ({
    user: { id: 'editor-1' },
    isAdmin: false
  }))
);

vi.mock('@carlinacms/sveltekit/server/permissions', () => ({
  requireAdmin: requireAdminMock,
  requireEditor: requireEditorMock
}));
vi.mock('@carlinacms/sveltekit/server/locale', () => ({
  getSiteLocale: vi.fn(),
  getSiteLocales: vi.fn(),
  getSiteConfiguration: vi.fn()
}));
vi.mock('@carlinacms/sveltekit/server/content/repository', () => ({
  getPage: vi.fn(),
  getAllPages: vi.fn(),
  getPageVariants: vi.fn()
}));

import { OperationInvocationError } from '@carlinacms/sveltekit/server/operations';
import {
  createAdminPageRevisionHandler,
  createAdminPageRevisionRestoreHandler,
  createAdminPageRevertHandler,
  createAdminPageRevisionsHandler
} from '@carlinacms/sveltekit/server/admin/page-history';

function event(
  params: { id: string; revisionId?: string },
  init?: RequestInit
) {
  return {
    params,
    request: new Request('https://example.test/api/history', init),
    locals: {} as App.Locals,
    getClientAddress: () => '127.0.0.1'
  };
}

function jsonPost(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  };
}

const frontendEditor = expect.objectContaining({
  surface: 'frontend',
  principal: expect.objectContaining({
    kind: 'staff',
    userId: 'editor-1',
    isAdmin: false
  })
});

describe('page history editor endpoints', () => {
  beforeEach(() => {
    requireAdminMock.mockClear();
    requireEditorMock.mockClear();
  });

  it('lists revisions through page.list-revisions', async () => {
    const revisions = [{ id: 'revision-1', revisionNumber: 1 }];
    const invoke = vi.fn().mockResolvedValue({
      ok: true as const,
      status: 200 as const,
      data: revisions
    });
    const handler = createAdminPageRevisionsHandler({ invoke } as any);

    const response = await handler(event({ id: 'page-1' }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ revisions });
    expect(requireEditorMock).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith(
      'page.list-revisions',
      { pageId: 'page-1' },
      frontendEditor
    );
  });

  it('reads one revision through page.read-revision', async () => {
    const revision = {
      id: 'revision-1',
      snapshot: { h1: 'Heading' },
      createdByName: 'Editor One'
    };
    const invoke = vi.fn().mockResolvedValue({
      ok: true as const,
      status: 200 as const,
      data: revision
    });
    const handler = createAdminPageRevisionHandler({ invoke } as any);

    const response = await handler(
      event({ id: 'page-1', revisionId: 'revision-1' })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ revision });
    expect(invoke).toHaveBeenCalledWith(
      'page.read-revision',
      { pageId: 'page-1', revisionId: 'revision-1' },
      frontendEditor
    );
  });

  it('restores a revision for an administrator through page.restore-revision', async () => {
    requireEditorMock.mockReturnValueOnce({
      user: { id: 'admin-1' },
      isAdmin: true
    });
    const page = { id: 'page-1', h1: 'Heading' };
    const invoke = vi.fn().mockResolvedValue({
      ok: true as const,
      status: 200 as const,
      data: {
        revisionId: 'revision-1',
        revisionNumber: 1,
        page,
        message: 'The revision was restored as a draft.'
      }
    });
    const handler = createAdminPageRevisionRestoreHandler({ invoke } as any);

    const response = await handler(
      event(
        { id: 'page-1', revisionId: 'revision-1' },
        jsonPost({ lockVersion: 7 })
      )
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      page,
      message: 'The revision was restored as a draft.'
    });
    expect(invoke).toHaveBeenCalledWith(
      'page.restore-revision',
      { pageId: 'page-1', revisionId: 'revision-1', lockVersion: 7 },
      expect.objectContaining({
        surface: 'frontend',
        principal: expect.objectContaining({
          kind: 'staff',
          userId: 'admin-1',
          isAdmin: true
        })
      })
    );
  });

  it('reverts to the published page through page.revert-to-published', async () => {
    const page = { id: 'page-1', h1: 'Published heading' };
    const invoke = vi.fn().mockResolvedValue({
      ok: true as const,
      status: 200 as const,
      data: { page, message: 'The draft now matches the published page.' }
    });
    const handler = createAdminPageRevertHandler({ invoke } as any);

    const response = await handler(
      event({ id: 'page-1' }, jsonPost({ lockVersion: 4 }))
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      page,
      message: 'The draft now matches the published page.'
    });
    expect(invoke).toHaveBeenCalledWith(
      'page.revert-to-published',
      { pageId: 'page-1', lockVersion: 4 },
      frontendEditor
    );
  });

  it('passes a refused revert through with its status and details', async () => {
    const invoke = vi.fn().mockResolvedValue({
      ok: false as const,
      status: 409 as const,
      message:
        'This page has never been published, so there is no published version to go back to.',
      details: { code: 'not_published' }
    });
    const handler = createAdminPageRevertHandler({ invoke } as any);

    const response = await handler(
      event({ id: 'page-1' }, jsonPost({ lockVersion: 4 }))
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      success: false,
      message:
        'This page has never been published, so there is no published version to go back to.',
      details: { code: 'not_published' }
    });
  });

  it('forwards a refusal’s code and params to the editor', async () => {
    const invoke = vi.fn().mockResolvedValue({
      ok: false as const,
      status: 409 as const,
      code: 'page.not_published',
      message:
        'This page has never been published, so there is no published version to go back to.',
      details: { code: 'not_published' }
    });
    const handler = createAdminPageRevertHandler({ invoke } as any);

    const response = await handler(
      event({ id: 'page-1' }, jsonPost({ lockVersion: 4 }))
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'page.not_published',
      message:
        'This page has never been published, so there is no published version to go back to.',
      details: { code: 'not_published' }
    });
  });

  it('forwards a restored revision’s success code to the editor', async () => {
    requireEditorMock.mockReturnValueOnce({
      user: { id: 'admin-1' },
      isAdmin: true
    });
    const page = { id: 'page-1', h1: 'Heading' };
    const invoke = vi.fn().mockResolvedValue({
      ok: true as const,
      status: 200 as const,
      data: {
        revisionId: 'revision-1',
        revisionNumber: 1,
        page,
        code: 'page.revision_restored',
        message: 'The revision was restored as a draft.'
      }
    });
    const handler = createAdminPageRevisionRestoreHandler({ invoke } as any);

    const response = await handler(
      event(
        { id: 'page-1', revisionId: 'revision-1' },
        jsonPost({ lockVersion: 7 })
      )
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      page,
      code: 'page.revision_restored',
      message: 'The revision was restored as a draft.'
    });
  });

  it('refuses a missing JSON body on both posting endpoints', async () => {
    const invoke = vi.fn();
    const restore = createAdminPageRevisionRestoreHandler({ invoke } as any);
    const revert = createAdminPageRevertHandler({ invoke } as any);

    for (const response of [
      await restore(
        event(
          { id: 'page-1', revisionId: 'revision-1' },
          { method: 'POST', body: 'not json' }
        )
      ),
      await revert(event({ id: 'page-1' }, { method: 'POST' }))
    ]) {
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        success: false
      });
    }
    expect(invoke).not.toHaveBeenCalled();
  });

  it('maps an operation invocation refusal to its status', async () => {
    const refusal = new OperationInvocationError(
      403,
      'operation_forbidden',
      'Operation "page.revert-to-published" requires administrator access.'
    );
    const invoke = vi.fn().mockRejectedValue(refusal);
    const revert = createAdminPageRevertHandler({ invoke } as any);
    const list = createAdminPageRevisionsHandler({ invoke } as any);

    const revertResponse = await revert(
      event({ id: 'page-1' }, jsonPost({ lockVersion: 4 }))
    );
    expect(revertResponse.status).toBe(403);
    await expect(revertResponse.json()).resolves.toEqual({
      success: false,
      message: refusal.message
    });

    const listResponse = await list(event({ id: 'page-1' }));
    expect(listResponse.status).toBe(403);
    await expect(listResponse.json()).resolves.toEqual({
      success: false,
      message: refusal.message
    });
  });
});
