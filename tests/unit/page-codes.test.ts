import { describe, expect, it, vi } from 'vitest';

const dbHolder = vi.hoisted(() => ({ current: null as unknown }));

vi.mock('@carlinacms/sveltekit/server/db', () => ({
  get db() {
    return dbHolder.current;
  }
}));

import { savePageMutation } from '@carlinacms/sveltekit/server/content/page-writer';
import { savePagePairMutation } from '@carlinacms/sveltekit/server/content/page-pair-writer';
import {
  deletePageDraft,
  unpublishPage
} from '@carlinacms/sveltekit/server/content/page-lifecycle-service';
import { listPageRevisions } from '@carlinacms/sveltekit/server/content/revision-service';

const editor = { user: { id: 'user-1' }, isAdmin: false } as const;
const adminActor = {
  userId: 'user-1',
  isAdmin: true,
  ipAddress: '127.0.0.1',
  surface: 'admin' as const
};

describe('page producer codes', () => {
  it('codes the unconfigured database on every page producer', async () => {
    dbHolder.current = null;

    const saved = await savePageMutation({
      pageId: 'page-1',
      input: {},
      intent: 'save',
      access: editor,
      ipAddress: '127.0.0.1'
    });
    expect(saved).toMatchObject({
      ok: false,
      status: 503,
      body: { code: 'page.database_not_configured' }
    });

    const pair = await savePagePairMutation({
      pageGroupId: 'group-1',
      sourcePageId: 'source-1',
      targetPageId: 'target-1',
      sourceInput: {},
      targetInput: {},
      intent: 'save',
      access: editor,
      ipAddress: '127.0.0.1'
    });
    expect(pair).toMatchObject({
      ok: false,
      status: 503,
      body: { code: 'page.database_not_configured' }
    });

    const unpublished = await unpublishPage('page-1', 1, adminActor);
    expect(unpublished).toMatchObject({
      ok: false,
      status: 503,
      code: 'page.database_not_configured',
      details: { code: 'page.database_not_configured' }
    });

    const deleted = await deletePageDraft('page-1', 1, adminActor);
    expect(deleted).toMatchObject({
      ok: false,
      status: 503,
      code: 'page.database_not_configured'
    });

    const revisions = await listPageRevisions('page-1');
    expect(revisions).toMatchObject({
      ok: false,
      status: 503,
      code: 'page.database_not_configured'
    });
  });

  it('refuses publishing without publisher access, with its code', async () => {
    // A truthy handle is enough: the refusal happens before any query.
    dbHolder.current = {};

    const saved = await savePageMutation({
      pageId: 'page-1',
      input: {},
      intent: 'publish',
      access: editor,
      ipAddress: '127.0.0.1'
    });
    expect(saved).toMatchObject({
      ok: false,
      status: 403,
      body: { code: 'page.publish_not_allowed' }
    });

    const pair = await savePagePairMutation({
      pageGroupId: 'group-1',
      sourcePageId: 'source-1',
      targetPageId: 'target-1',
      sourceInput: {},
      targetInput: {},
      intent: 'publish-both',
      access: editor,
      ipAddress: '127.0.0.1'
    });
    expect(pair).toMatchObject({
      ok: false,
      status: 403,
      body: { code: 'page.publish_not_allowed' }
    });
  });

  it('codes flattened draft-field errors on a refused save', async () => {
    dbHolder.current = {};

    const saved = await savePageMutation({
      pageId: 'page-1',
      input: {
        h1: '',
        introduction: 'Introduction',
        bodyHtml: '',
        lockVersion: 1
      },
      intent: 'save',
      access: editor,
      ipAddress: '127.0.0.1'
    });

    expect(saved.ok).toBe(false);
    if (saved.ok) return;
    expect(saved.body).toMatchObject({ code: 'page.review_fields' });
    const coded = saved.body.codedFieldErrors as Record<
      string,
      Array<{ code: string; params?: Record<string, unknown> }>
    >;
    expect(coded.h1?.[0]).toMatchObject({
      code: 'page.field_too_short',
      params: { field: 'h1', label: 'Page heading', minimum: 1 }
    });
    // The string field errors existing readers use are still there.
    const fieldErrors = saved.body.fieldErrors as Record<string, string[]>;
    expect(fieldErrors.h1).toEqual(['A page heading is required.']);
  });
});
