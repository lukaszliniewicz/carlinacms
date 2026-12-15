import { describe, expect, it, vi } from 'vitest';
import {
  createConsentAdminActions,
  loadAdminConsent
} from '@carlinacms/module-consent/server/admin';

const adminEvent = (form?: FormData) => ({
  locals: {
    user: { id: 'admin-1', role: 'admin' },
    session: { id: 'session-1' }
  },
  getClientAddress: () => '127.0.0.1',
  ...(form
    ? {
        request: new Request('http://localhost/admin/consent', {
          method: 'POST',
          body: form
        })
      }
    : {})
});

describe('Consent administrator route adapter', () => {
  it('loads only the private catalogue through an authenticated admin context', async () => {
    const catalogue = {
      documents: [],
      versions: [],
      localizations: [],
      purposes: []
    };
    const invoke = vi.fn(async () => ({
      ok: true,
      status: 200,
      data: catalogue
    }));
    const data = await loadAdminConsent(
      adminEvent() as never,
      { invoke } as never,
      ['en', 'pl']
    );
    expect(data).toMatchObject({ catalogue, activeLocales: ['en', 'pl'] });
    expect(invoke).toHaveBeenCalledWith(
      'consent.catalogue.read',
      {},
      expect.objectContaining({
        surface: 'admin',
        principal: expect.objectContaining({ kind: 'staff', isAdmin: true })
      })
    );
  });

  it('fails closed when a nominally successful operation omits its catalogue projection', async () => {
    const invoke = vi.fn(async () => ({ ok: true, status: 200 }));
    const data = await loadAdminConsent(
      adminEvent() as never,
      { invoke } as never,
      ['en', 'pl']
    );
    expect(data.catalogue).toEqual({
      documents: [],
      versions: [],
      localizations: [],
      purposes: []
    });
    expect(data.error).toMatch(/catalogue loading/u);
  });

  it('uses server-issued identities and the standard lockVersion operation envelope', async () => {
    const invoke = vi.fn(async () => ({
      ok: true,
      status: 200,
      data: { id: 'saved' }
    }));
    const form = new FormData();
    form.set('documentId', 'document-1');
    form.set('documentCode', 'privacy-notice');
    form.set('versionLabel', '2026.09');
    form.set('lockVersion', '4');
    const actions = createConsentAdminActions(
      { invoke } as never,
      () => 'server-version-id'
    );
    await expect(
      actions.createVersion(adminEvent(form) as never)
    ).rejects.toMatchObject({
      status: 303,
      location: '/admin/consent?document=privacy-notice'
    });
    expect(invoke).toHaveBeenCalledWith(
      'consent.document-version.create',
      {
        id: 'server-version-id',
        documentId: 'document-1',
        versionLabel: '2026.09',
        lockVersion: 4
      },
      expect.objectContaining({ surface: 'admin' })
    );
  });

  it('requires explicit live-state confirmation before invoking publish or retire', async () => {
    const invoke = vi.fn();
    const form = new FormData();
    form.set('documentCode', 'privacy-notice');
    form.set('versionId', 'version-1');
    form.set('lockVersion', '2');
    const result = await createConsentAdminActions({
      invoke
    } as never).publishVersion(adminEvent(form) as never);
    expect(result).toMatchObject({ status: 400, data: { success: false } });
    expect(invoke).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toMatch(
      /contentHash|tokenHash|subjectId/u
    );
  });
});
