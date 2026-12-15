import { beforeEach, describe, expect, it, vi } from 'vitest';

const { requireEditorMock, getSiteLocaleMock, getAllPagesMock } = vi.hoisted(
  () => ({
    requireEditorMock: vi.fn(),
    getSiteLocaleMock: vi.fn(),
    getAllPagesMock: vi.fn()
  })
);

vi.mock('@carlinacms/sveltekit/server/permissions', () => ({
  requireEditor: requireEditorMock
}));
vi.mock('@carlinacms/sveltekit/server/locale', () => ({
  getSiteLocale: getSiteLocaleMock
}));
vi.mock('@carlinacms/sveltekit/server/content/repository', () => ({
  getAllPages: getAllPagesMock
}));

import { listLinkTargets } from '@carlinacms/sveltekit/server/admin/link-targets';

const request = (query: string) => ({
  locals: {} as App.Locals,
  url: new URL(`http://localhost/api/admin/link-targets${query}`)
});

describe('pages an editor can link to', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSiteLocaleMock.mockImplementation(async (code: string) =>
      code === 'pl' ? { code } : undefined
    );
  });

  it('lists the published pages of one language by title', async () => {
    getAllPagesMock.mockResolvedValue([
      { id: 'b', locale: 'pl', slug: 'zespol', h1: 'Zespół', isLive: true },
      { id: 'a', locale: 'pl', slug: '', h1: 'Ąkacja', isLive: true },
      { id: 'c', locale: 'pl', slug: 'stara', h1: 'Stara', isLive: false }
    ]);
    const response = await listLinkTargets(request('?locale=pl'));
    expect(requireEditorMock).toHaveBeenCalled();
    expect(getAllPagesMock).toHaveBeenCalledWith('pl');
    expect(await response.json()).toEqual({
      pages: [
        { id: 'a', title: 'Ąkacja', href: '/pl' },
        { id: 'b', title: 'Zespół', href: '/pl/zespol' }
      ]
    });
  });

  it('refuses a language the site does not have', async () => {
    for (const query of ['', '?locale=xx']) {
      const response = await listLinkTargets(request(query));
      expect(response.status).toBe(400);
    }
    expect(getAllPagesMock).not.toHaveBeenCalled();
  });
});
