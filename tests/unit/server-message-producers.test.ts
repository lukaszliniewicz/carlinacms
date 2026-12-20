import { describe, expect, it, vi } from 'vitest';

vi.mock('@carlinacms/sveltekit/server/db', () => ({ db: null }));

import {
  listThemeRevisions,
  restoreThemeRevision,
  updateBrandProfile,
  updateSiteSeoSettings,
  updateThemeSettings
} from '@carlinacms/sveltekit/server/presentation-service';
import {
  inviteUser,
  listUsers,
  resetUserPassword,
  updateUserAccess
} from '@carlinacms/sveltekit/server/user-admin-service';
import {
  createNavigationItem,
  deleteNavigationItem,
  listNavigation
} from '@carlinacms/sveltekit/server/navigation-service';
import {
  createRedirect,
  listRedirects
} from '@carlinacms/sveltekit/server/redirect-service';
import {
  deleteMediaAsset,
  getMediaAsset
} from '@carlinacms/sveltekit/server/media-admin-service';
import {
  completeTemporaryPasswordChange,
  TemporaryPasswordChangeError
} from '@carlinacms/sveltekit/server/user-provisioning';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { createAgentAccessActions } from '@carlinacms/agent/admin/agent-access';
import {
  createCredentialOperationRegistrations,
  createServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import { createMediaAdminActions } from '@carlinacms/media/server/routes';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';

const actor: SiteActor = {
  userId: 'admin-1',
  isAdmin: true,
  ipAddress: '127.0.0.1',
  surface: 'admin'
};

const adminLocals = {
  user: { id: 'admin-1', role: 'admin' },
  session: { id: 'session-1' }
} as never;

const formEvent = (fields: Record<string, string> = {}) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return {
    locals: adminLocals,
    request: new Request('http://example.test/admin', {
      method: 'POST',
      body: data
    }),
    getClientAddress: () => '127.0.0.1'
  } as never;
};

describe('presentation producers without a database', () => {
  it('codes the brand, theme and search engine updates', async () => {
    await expect(
      updateBrandProfile(
        {
          schemaVersion: 1,
          organization: {
            name: 'Example',
            countryCode: 'PL',
            contactType: 'support'
          },
          media: {}
        },
        0,
        actor
      )
    ).resolves.toMatchObject({
      ok: false,
      status: 503,
      code: 'brand.database_not_configured'
    });
    await expect(
      updateThemeSettings({ schemaVersion: 1, values: {} }, 0, actor)
    ).resolves.toMatchObject({
      ok: false,
      status: 503,
      code: 'theme.database_not_configured'
    });
    await expect(listThemeRevisions()).resolves.toMatchObject({
      ok: false,
      status: 503,
      code: 'theme.database_not_configured'
    });
    await expect(
      restoreThemeRevision('revision-1', 1, actor)
    ).resolves.toMatchObject({
      ok: false,
      status: 503,
      code: 'theme.database_not_configured'
    });
    await expect(
      updateSiteSeoSettings(
        { schemaVersion: 1, indexingEnabled: true, localizations: {} },
        0,
        actor
      )
    ).resolves.toMatchObject({
      ok: false,
      status: 503,
      code: 'seo.database_not_configured'
    });
  });
});

describe('user producers without a database', () => {
  it('codes inviting, listing, updating and resetting users', async () => {
    await expect(
      inviteUser(
        {
          name: 'Editor',
          email: 'editor@example.test',
          role: 'editor',
          provisioningMethod: 'temporary_password'
        },
        actor
      )
    ).resolves.toMatchObject({
      ok: false,
      status: 503,
      code: 'users.database_not_configured'
    });
    await expect(listUsers()).resolves.toMatchObject({
      ok: false,
      status: 503,
      code: 'users.database_not_configured'
    });
    await expect(updateUserAccess('user-1', {}, actor)).resolves.toMatchObject({
      ok: false,
      status: 503,
      code: 'users.database_not_configured'
    });
    await expect(
      resetUserPassword('user-1', { password: 'long enough password' }, actor)
    ).resolves.toMatchObject({
      ok: false,
      status: 503,
      code: 'users.database_not_configured'
    });
  });

  it('codes the temporary password change refusal', async () => {
    const failure = await completeTemporaryPasswordChange({
      userId: 'user-1',
      sessionId: 'session-1',
      newPassword: 'long enough password',
      ipAddress: '127.0.0.1'
    }).catch((cause: unknown) => cause);

    expect(failure).toBeInstanceOf(TemporaryPasswordChangeError);
    expect(failure).toMatchObject({
      code: 'auth.database_not_configured',
      message: 'Database unavailable.'
    });
  });
});

describe('menu, redirect and media producers without a database', () => {
  it('codes navigation refusals', async () => {
    await expect(listNavigation()).resolves.toMatchObject({
      ok: false,
      status: 503,
      code: 'menus.database_not_configured'
    });
    await expect(createNavigationItem({}, actor)).resolves.toMatchObject({
      ok: false,
      status: 503,
      code: 'menus.database_not_configured'
    });
    await expect(
      deleteNavigationItem('item-1', 1, actor)
    ).resolves.toMatchObject({
      ok: false,
      status: 503,
      code: 'menus.database_not_configured'
    });
  });

  it('codes redirect refusals', async () => {
    await expect(listRedirects()).resolves.toMatchObject({
      ok: false,
      status: 503,
      code: 'redirects.database_not_configured'
    });
    await expect(createRedirect({}, actor)).resolves.toMatchObject({
      ok: false,
      status: 503,
      code: 'redirects.database_not_configured'
    });
  });

  it('codes media refusals', async () => {
    await expect(getMediaAsset('asset-1')).resolves.toMatchObject({
      ok: false,
      status: 503,
      code: 'media.database_not_configured'
    });
    await expect(deleteMediaAsset('asset-1', 1, actor)).resolves.toMatchObject({
      ok: false,
      status: 503,
      code: 'media.database_not_configured'
    });
  });

  it('codes choosing no file in the media library', async () => {
    const actions = createMediaAdminActions({
      invoke: vi.fn()
    } as never);
    const result = (await actions.upload(formEvent() as never)) as {
      status?: number;
      data?: { code?: string; success?: boolean };
    };

    expect(result.status).toBe(400);
    expect(result.data?.code).toBe('media.choose_file');
  });
});

describe('agent access without a database', () => {
  it('codes creating an app password', async () => {
    const credentialOperations = coreCmsModule.operations.filter((operation) =>
      operation.id.startsWith('credential.')
    );
    const registry = createServerOperationRegistry(
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [{ ...coreCmsModule, operations: credentialOperations }]
      }),
      createCredentialOperationRegistrations({ toolPrefix: 'example' })
    );
    const actions = createAgentAccessActions(registry);
    const result = (await actions.create(formEvent({ name: 'Test' }))) as {
      status?: number;
      data?: { code?: string; success?: boolean };
    };

    expect(result.status).toBe(503);
    expect(result.data?.code).toBe('agent.database_not_configured');
  });
});
