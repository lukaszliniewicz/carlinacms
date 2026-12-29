import { error, fail, redirect } from '@sveltejs/kit';
import type { ApplicationRuntime } from '@carlinacms/core/application-runtime';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations';
import { engineAdminScreenIds as ids } from '@carlinacms/sveltekit/admin/screen-ids';
import { projectOAuthConsent } from '@carlinacms/sveltekit/server/api/oauth-consent';
import { readGrantedOAuthScopes } from '@carlinacms/sveltekit/server/api/oauth-grants';
import { ASKED_SCOPE_PARAMETER } from '@carlinacms/sveltekit/server/api/oauth-scope-offer';
import { getConfiguredCmsAuth } from '@carlinacms/sveltekit/server/auth-context';
import { requireEditor } from '@carlinacms/sveltekit/server/permissions';
import {
  completeTemporaryPasswordChange,
  TemporaryPasswordChangeError
} from '@carlinacms/sveltekit/server/user-provisioning';
import {
  createAdminCollectionActions,
  createAdminCollectionRecordActions,
  loadAdminCollection,
  loadAdminCollectionRecord
} from './collections';
import {
  createAdminNavigationActions,
  loadAdminNavigation
} from './navigation';
import {
  createAdminPageActions,
  createAdminPageEditorActions,
  createAdminRevisionActions,
  loadAdminPageEditor,
  loadAdminPages,
  loadAdminRevisions
} from './pages';
import {
  createAdminBrandActions,
  createAdminSiteSeoActions,
  createAdminThemeActions,
  loadAdminBrand,
  loadAdminSiteSeo,
  loadAdminTheme
} from './presentation';
import { loadAdminDashboard } from './profile';
import { createAdminRedirectActions, loadAdminRedirects } from './redirects';
import { createAdminLanguageActions, loadAdminLanguages } from './languages';
import type {
  AdminScreen,
  AdminScreenAction,
  AdminScreenLoadEvent
} from './router';
import {
  createOperationAdminUserActions,
  loadOperationAdminUsers
} from './users';

export interface EngineAdminScreenOptions {
  readonly registry: ServerOperationRegistry;
  readonly runtime: ApplicationRuntime;
  readonly pageEditor?: {
    /**
     * A site-owned block offered in the editor's palette, computed from the
     * editor's loaded data, for example a block the site decorates onto the page.
     */
    readonly dynamicBlock?: (data: Record<string, unknown>) => unknown;
  };
}

/*
 * Mounted screens receive params from the router rather than from a route
 * of their own; these narrow the generic record to what each loader reads.
 */
type WithParams<TName extends string> = AdminScreenLoadEvent & {
  params: Record<TName, string>;
};

const actionsOf = (actions: object) =>
  actions as Readonly<Record<string, AdminScreenAction>>;

async function loadOAuthConsent({
  locals,
  request,
  url
}: AdminScreenLoadEvent) {
  const access = requireEditor(locals);
  const clientId = url.searchParams.get('client_id');
  if (!clientId) {
    error(400, 'The OAuth request is missing its client identifier.');
  }
  const client = await getConfiguredCmsAuth().api.getOAuthClientPublic({
    query: { client_id: clientId },
    headers: request.headers
  });
  const consent = projectOAuthConsent({
    requestedScope: url.searchParams.get('scope'),
    askedScope: url.searchParams.get(ASKED_SCOPE_PARAMETER),
    grantedScopes: await readGrantedOAuthScopes(
      client.client_id,
      access.user.id
    ),
    clientUri: client.client_uri,
    isAdmin: access.isAdmin,
    canPublish: access.canPublish
  });
  return {
    client: {
      id: client.client_id,
      name: client.client_name || 'Unnamed MCP client',
      uri: consent.clientUri
    },
    requestedScopes: consent.requestedScopes,
    preselectedScopes: consent.preselectedScopes,
    askedScopes: consent.askedScopes,
    privilegedWithheld: consent.privilegedWithheld
  };
}

const changePasswordActions = {
  change: async ({
    getClientAddress,
    locals,
    request
  }: Parameters<AdminScreenAction>[0]) => {
    const access = requireEditor(locals);
    if (!locals.passwordChangeRequired) redirect(303, '/admin');

    const data = await request.formData();
    const newPassword = String(data.get('newPassword') ?? '');
    const confirmPassword = String(data.get('confirmPassword') ?? '');

    if (newPassword.length < 12 || newPassword.length > 128) {
      return fail(400, {
        message: 'Use between 12 and 128 characters.',
        code: 'auth.password_length',
        params: { minimum: 12, maximum: 128 }
      });
    }
    if (newPassword !== confirmPassword) {
      return fail(400, {
        message: 'The new passwords do not match.',
        code: 'auth.passwords_do_not_match'
      });
    }
    try {
      await completeTemporaryPasswordChange({
        userId: access.user.id,
        sessionId: access.session.id,
        newPassword,
        ipAddress: getClientAddress()
      });
    } catch (cause) {
      if (!(cause instanceof TemporaryPasswordChangeError)) {
        console.error(
          'Unable to complete the temporary-password change.',
          cause
        );
      }
      return fail(400, {
        message:
          cause instanceof TemporaryPasswordChangeError
            ? cause.message
            : 'Could not change the password. Please try again.',
        code:
          cause instanceof TemporaryPasswordChangeError && cause.code
            ? cause.code
            : 'auth.password_change_failed',
        ...(cause instanceof TemporaryPasswordChangeError && cause.params
          ? { params: cause.params }
          : {})
      });
    }

    redirect(303, '/admin');
  }
};

/**
 * The administration screens `@carlinacms/sveltekit` owns. The media and
 * agent-access screens come from `@carlinacms/media` and
 * `@carlinacms/agent`, which own their behaviour.
 */
export function createEngineAdminScreens(
  options: EngineAdminScreenOptions
): AdminScreen[] {
  const { registry, runtime } = options;
  const dynamicBlock = options.pageEditor?.dynamicBlock;
  return [
    { id: ids.dashboard, path: '', load: () => loadAdminDashboard() },
    {
      id: ids.pages,
      path: 'pages',
      load: (event) => loadAdminPages(event),
      actions: actionsOf(createAdminPageActions(registry))
    },
    {
      id: ids.pageEditor,
      path: 'edit/[locale]/[slug]',
      load: async (event) => {
        const data = await loadAdminPageEditor(
          event as WithParams<'locale' | 'slug'>,
          runtime
        );
        return dynamicBlock
          ? { ...data, dynamicBlock: dynamicBlock(data) }
          : data;
      },
      actions: actionsOf(createAdminPageEditorActions(registry))
    },
    {
      id: ids.collection,
      path: 'collections/[collection]',
      load: (event) =>
        loadAdminCollection(event as WithParams<'collection'>, registry),
      actions: actionsOf(createAdminCollectionActions(registry))
    },
    {
      id: ids.collectionRecord,
      path: 'collections/[collection]/[id]',
      load: (event) =>
        loadAdminCollectionRecord(
          event as WithParams<'collection' | 'id'>,
          registry
        ),
      actions: actionsOf(createAdminCollectionRecordActions(registry))
    },
    {
      id: ids.revisions,
      path: 'revisions/[pageId]',
      load: (event) =>
        loadAdminRevisions(event as WithParams<'pageId'>, registry),
      actions: actionsOf(createAdminRevisionActions(registry))
    },
    {
      id: ids.brand,
      path: 'brand',
      load: (event) => loadAdminBrand(event, registry),
      actions: actionsOf(createAdminBrandActions(registry))
    },
    {
      id: ids.theme,
      path: 'theme',
      load: (event) => loadAdminTheme(event, registry),
      actions: actionsOf(createAdminThemeActions(registry))
    },
    {
      id: ids.seo,
      path: 'seo',
      load: (event) => loadAdminSiteSeo(event, registry),
      actions: actionsOf(createAdminSiteSeoActions(registry))
    },
    {
      id: ids.navigation,
      path: 'navigation',
      load: (event) => loadAdminNavigation(event, registry),
      actions: actionsOf(createAdminNavigationActions(registry))
    },
    {
      id: ids.languages,
      path: 'languages',
      load: (event) => loadAdminLanguages(event, registry),
      actions: actionsOf(createAdminLanguageActions(registry))
    },
    {
      id: ids.redirects,
      path: 'redirects',
      load: (event) => loadAdminRedirects(event, registry),
      actions: actionsOf(createAdminRedirectActions(registry))
    },
    {
      id: ids.users,
      path: 'users',
      load: (event) => loadOperationAdminUsers(event, registry),
      actions: actionsOf(createOperationAdminUserActions(registry))
    },
    { id: ids.security, path: 'security' },
    { id: ids.oauthConsent, path: 'oauth/consent', load: loadOAuthConsent },
    { id: ids.login, path: 'login' },
    { id: ids.twoFactor, path: 'two-factor' },
    { id: ids.forgotPassword, path: 'forgot-password' },
    { id: ids.resetPassword, path: 'reset-password' },
    {
      id: ids.changePassword,
      path: 'change-password',
      actions: changePasswordActions
    }
  ];
}
