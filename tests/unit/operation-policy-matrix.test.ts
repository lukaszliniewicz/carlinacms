import { describe, expect, it } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  type CmsModule,
  type OperationRole
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { bookingCmsModule } from '@carlinacms/module-booking/definition';
import { consentCmsModule } from '@carlinacms/module-consent/definition';
import { crmCmsModule } from '@carlinacms/module-crm/definition';
import { newsCmsModule } from '@carlinacms/module-news/definition';
import { peopleCmsModule } from '@carlinacms/module-people/definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import {
  createServerOperationRegistry,
  OperationInvocationError,
  operationContextFromCredential,
  operationContextFromEditor,
  type OperationContext,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import { getOperationRegistry } from '$lib/site/server/operations';

/**
 * The minimum staff role for every operation in the reference site's CMS
 * registry. Written out by hand from the P3.4 decision (publish, unpublish
 * and schedule move to publisher; everything else admin stays admin) rather
 * than derived from `policy.role`, so a definition change cannot silently
 * change the expectation.
 */
const minimumRoleByOperation: Readonly<Record<string, OperationRole>> = {
  // Site configuration and user administration stay admin-only.
  'site.overview': 'editor',
  'brand.read': 'editor',
  'brand.update': 'admin',
  'theme.read': 'editor',
  'theme.validate': 'editor',
  'theme.update': 'admin',
  'theme.list-revisions': 'admin',
  'theme.restore': 'admin',
  'site-seo.read': 'editor',
  'site-seo.update': 'admin',
  // Navigation, language and redirect reads stay editor level; every command
  // is administrator configuration work.
  'navigation.read': 'editor',
  'navigation.item.add': 'admin',
  'navigation.item.update': 'admin',
  'navigation.item.move': 'admin',
  'navigation.item.remove': 'admin',
  'locale.list': 'editor',
  'locale.messages.read': 'editor',
  'locale.create': 'admin',
  'locale.update': 'admin',
  'locale.messages.update': 'admin',
  'redirect.list': 'editor',
  'redirect.create': 'admin',
  'redirect.update': 'admin',
  'redirect.remove': 'admin',
  // Media reads and drafts are editor work; permanent deletion is
  // administrator work with the content:delete scope and an attestation.
  'media.list': 'editor',
  'media.read': 'editor',
  'media.upload': 'editor',
  'media.update': 'editor',
  'media.delete': 'admin',
  'media.openverse.search': 'editor',
  'media.openverse.import': 'editor',
  'user.list': 'admin',
  'user.invite': 'admin',
  'user.update': 'admin',
  // Agent credential administration stays admin-only.
  'credential.list': 'admin',
  'credential.create': 'admin',
  'credential.revoke': 'admin',
  'credential.oauth-grant.update': 'admin',
  'credential.oauth-grant.revoke': 'admin',
  // Page queries and draft writes are editor work.
  'page.list': 'editor',
  'page.read': 'editor',
  'page.translation-status': 'editor',
  'page.list-revisions': 'editor',
  'page.read-revision': 'editor',
  'page.preview-seo': 'editor',
  'page.validate': 'editor',
  'editable-surface.list': 'editor',
  'editable-surface.read': 'editor',
  'editable-surface.translation-status': 'editor',
  'editable-surface.validate': 'editor',
  'page.create': 'editor',
  'page.translate': 'editor',
  'page.update': 'editor',
  'editable-surface.update': 'editor',
  'page.update-pair': 'editor',
  'page.revert-to-published': 'editor',
  // Publishing a page is publisher work.
  'page.publish': 'publisher',
  'page.publish-pair': 'publisher',
  'page.unpublish': 'publisher',
  // Moving a live page and timing its publication are publisher work too.
  'page.change-slug': 'publisher',
  'page.schedule': 'publisher',
  'page.cancel-schedule': 'publisher',
  // Deleting a draft and restoring a revision stay admin work.
  'page.delete-draft': 'admin',
  'page.restore-revision': 'admin',
  // Collection records follow the localized record policy: editors draft,
  // publishers publish and unpublish, administrators remove.
  'collection.catalogue': 'editor',
  'collection.list': 'editor',
  'collection.read': 'editor',
  'collection.create': 'editor',
  'collection.translate': 'editor',
  'collection.update': 'editor',
  'collection.reorder': 'editor',
  'collection.publish': 'publisher',
  'collection.unpublish': 'publisher',
  'collection.remove': 'admin'
};

/**
 * Publish-family operations outside the core registry. Content publishing
 * moves to publisher; legal-document and booking configuration publishing
 * stays admin because it is configuration, not content publishing.
 */
const minimumRoleByModuleOperation: Readonly<Record<string, OperationRole>> = {
  'news.article.archive': 'publisher',
  'news.article.unpublish': 'publisher',
  'news.article.schedule': 'publisher',
  'news.article.cancel-schedule': 'publisher',
  'news.configuration.update': 'admin',
  'people.publish': 'publisher',
  'people.remove': 'admin',
  'consent.document-version.publish': 'admin',
  'consent.document-version.retire': 'admin',
  'booking.pricing-plan.publish': 'admin',
  'booking.reservation-policy.publish': 'admin'
};

const roleRank: Readonly<Record<OperationRole, number>> = {
  editor: 0,
  publisher: 1,
  admin: 2
};

function staffContext(role: OperationRole): OperationContext {
  return operationContextFromEditor(
    {
      user: { id: `${role}-user` },
      isAdmin: role === 'admin',
      canPublish: role !== 'editor'
    },
    '127.0.0.1'
  );
}

/** An editor-role API credential holding every scope an editor may hold. */
const editorApiCredential: ApiCredential = {
  id: 'matrix-api-credential',
  kind: 'app-password',
  userId: 'editor-api-user',
  clientId: 'matrix-client',
  name: 'Matrix editor API',
  roles: ['editor'],
  isAdmin: false,
  canPublish: false,
  scopes: [
    'schema:read',
    'content:read',
    'content:write',
    'translations:write',
    'media:read',
    'media:write',
    'site:read'
  ],
  ipAddress: '127.0.0.1',
  token: 'matrix-token'
};

function stubRegistry(modules: readonly CmsModule[]): ServerOperationRegistry {
  const cmsRegistry = createCmsRegistry({
    engineVersion: CMS_ENGINE_VERSION,
    modules
  });
  return createServerOperationRegistry(
    cmsRegistry,
    cmsRegistry.operations
      .filter((operation) => operation.policy)
      .map((operation) => ({
        id: operation.id,
        handler: async () => ({ ok: true })
      }))
  );
}

async function expectAllowed(
  registry: ServerOperationRegistry,
  operationId: string,
  context: OperationContext
) {
  await expect(
    registry.invoke(operationId, { lockVersion: 1 }, context)
  ).resolves.toEqual({ ok: true });
}

async function expectForbidden(
  registry: ServerOperationRegistry,
  operationId: string,
  context: OperationContext
) {
  const failure = await registry
    .invoke(operationId, { lockVersion: 1 }, context)
    .then(
      () => null,
      (cause: unknown) => cause
    );
  expect(failure, `${operationId} should be forbidden`).toBeInstanceOf(
    OperationInvocationError
  );
  expect(failure).toMatchObject({ status: 403 });
}

describe('operation policy matrix', () => {
  it('covers every operation in the CMS registry', () => {
    const siteRegistry = getOperationRegistry();
    const cmsOperationIds = siteRegistry.cmsRegistry.operations
      .filter((operation) => operation.policy)
      .map((operation) => operation.id)
      .sort();
    const serverOperationIds = siteRegistry.operations
      .map((operation) => operation.definition.id)
      .sort();

    expect(serverOperationIds).toEqual(cmsOperationIds);
    expect(Object.keys(minimumRoleByOperation).sort()).toEqual(cmsOperationIds);
  });

  it.each(['editor', 'publisher', 'admin'] as const)(
    'allows exactly the operations at or above %s for staff',
    async (actorRole) => {
      const registry = stubRegistry([coreCmsModule]);
      const context = staffContext(actorRole);
      for (const [operationId, minimumRole] of Object.entries(
        minimumRoleByOperation
      )) {
        if (roleRank[actorRole] >= roleRank[minimumRole]) {
          await expectAllowed(registry, operationId, context);
        } else {
          await expectForbidden(registry, operationId, context);
        }
      }
    }
  );

  it('allows an editor API principal only editor operations', async () => {
    const registry = stubRegistry([coreCmsModule]);
    const context = operationContextFromCredential(
      editorApiCredential,
      'rest',
      'matrix-api-key-1'
    );
    for (const [operationId, minimumRole] of Object.entries(
      minimumRoleByOperation
    )) {
      if (minimumRole === 'editor') {
        await expectAllowed(registry, operationId, context);
      } else {
        await expectForbidden(registry, operationId, context);
      }
    }
  });

  it('keeps module publish-family operations at their decided roles', async () => {
    const registry = stubRegistry([
      coreCmsModule,
      newsCmsModule,
      peopleCmsModule,
      consentCmsModule,
      crmCmsModule,
      bookingCmsModule
    ]);
    for (const [operationId, minimumRole] of Object.entries(
      minimumRoleByModuleOperation
    )) {
      expect(registry.has(operationId), `${operationId} should be active`).toBe(
        true
      );
      for (const actorRole of ['editor', 'publisher', 'admin'] as const) {
        if (roleRank[actorRole] >= roleRank[minimumRole]) {
          await expectAllowed(registry, operationId, staffContext(actorRole));
        } else {
          await expectForbidden(registry, operationId, staffContext(actorRole));
        }
      }
    }
  });
});
