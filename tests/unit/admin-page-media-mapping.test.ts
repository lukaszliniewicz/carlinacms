import { describe, expect, it, vi } from 'vitest';

const requireEditorMock = vi.hoisted(() =>
  vi.fn(() => ({
    user: { id: 'editor-1' },
    isAdmin: false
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
  requireEditor: requireEditorMock,
  requireAdmin: vi.fn()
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

import { createAdminPageEditorActions } from '@carlinacms/sveltekit/server/admin/pages';

const baseFields: Record<string, string> = {
  h1: 'Media page',
  introduction: 'Introduction',
  bodyHtml: '<p>Body</p>',
  lockVersion: '3'
};

function saveEvent(fields: Record<string, string>) {
  return {
    request: new Request(
      'https://example.test/admin/edit/en/media-page?/save',
      {
        method: 'POST',
        body: new URLSearchParams(fields)
      }
    ),
    locals: {} as App.Locals,
    params: { locale: 'en', slug: 'media-page' },
    getClientAddress: () => '127.0.0.1'
  };
}

function editorAction(result: unknown) {
  const invoke = vi.fn(async () => result);
  const action = createAdminPageEditorActions({ invoke } as any).save;
  return { invoke, action };
}

function invokedInput(invoke: ReturnType<typeof vi.fn>) {
  const call = invoke.mock.calls[0] as unknown[] | undefined;
  if (!call) throw new Error('The operation was not invoked.');
  expect(call[0]).toBe('page.update');
  return (call[1] as { input: Record<string, unknown> }).input;
}

describe('admin page save media mapping', () => {
  it('maps absent media fields to undefined so the current images are kept', async () => {
    const { invoke, action } = editorAction({
      ok: true,
      status: 200,
      body: { success: true }
    });

    await action(saveEvent({ ...baseFields }));

    const input = invokedInput(invoke);
    expect(input.heroMediaId).toBeUndefined();
    expect(input.socialMediaId).toBeUndefined();
  });

  it('maps empty media fields to null so the images are removed', async () => {
    const { invoke, action } = editorAction({
      ok: true,
      status: 200,
      body: { success: true }
    });

    await action(
      saveEvent({ ...baseFields, heroMediaId: '', socialMediaId: '' })
    );

    const input = invokedInput(invoke);
    expect(input.heroMediaId).toBeNull();
    expect(input.socialMediaId).toBeNull();
  });

  it('maps posted media ids through unchanged', async () => {
    const { invoke, action } = editorAction({
      ok: true,
      status: 200,
      body: { success: true }
    });

    await action(
      saveEvent({
        ...baseFields,
        heroMediaId: 'hero-media-1',
        socialMediaId: 'social-media-1'
      })
    );

    const input = invokedInput(invoke);
    expect(input.heroMediaId).toBe('hero-media-1');
    expect(input.socialMediaId).toBe('social-media-1');
  });

  it('returns the media choices in values when the save is refused', async () => {
    const { action } = editorAction({
      ok: false,
      status: 400,
      body: { success: false, message: 'Review the highlighted fields.' }
    });

    const result = await action(
      saveEvent({
        ...baseFields,
        heroMediaId: 'hero-media-9',
        socialMediaId: ''
      })
    );

    expect(result).toMatchObject({
      status: 400,
      data: {
        success: false,
        values: expect.objectContaining({
          heroMediaId: 'hero-media-9',
          socialMediaId: null
        })
      }
    });
  });
});
