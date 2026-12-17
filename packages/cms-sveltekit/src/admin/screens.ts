import type { Component } from 'svelte';
import { engineAdminScreenIds } from './screen-ids';

/**
 * Administration screens are mounted by one `admin/[...path]` route. The
 * server router answers with the screen id; this module turns the id into
 * the screen's component. Each component is its own dynamic import, so a
 * screen's code is fetched only when an editor opens it, and none of it is
 * reachable from a public page.
 */

export interface AdminScreenProps {
  readonly data: any;
  readonly form: any;
}

export type AdminScreenComponent = Component<AdminScreenProps>;
export type AdminScreenComponentLoader = () => Promise<{
  default: AdminScreenComponent;
}>;
export type AdminScreenComponents = Readonly<
  Record<string, AdminScreenComponentLoader>
>;

export { engineAdminScreenIds } from './screen-ids';

const ids = engineAdminScreenIds;

/**
 * Declare one screen's component loader. Screens take `{ data, form }` with
 * their own data types; the router guarantees each receives the data its
 * loader returned. Modules use this for the component maps they export.
 */
export function adminScreenComponent(
  load: () => Promise<{ default: unknown }>
): AdminScreenComponentLoader {
  return load as AdminScreenComponentLoader;
}

const screen = adminScreenComponent;

export const engineAdminScreenComponents: AdminScreenComponents = {
  [ids.dashboard]: screen(
    () => import('../components/admin/AdminDashboard.svelte')
  ),
  [ids.pages]: screen(() => import('../components/admin/AdminPages.svelte')),
  [ids.pageEditor]: screen(
    () => import('../components/admin/AdminPageEditorScreen.svelte')
  ),
  [ids.collection]: screen(
    () => import('../components/admin/AdminCollection.svelte')
  ),
  [ids.collectionRecord]: screen(
    () => import('../components/admin/AdminCollectionRecord.svelte')
  ),
  [ids.revisions]: screen(
    () => import('../components/admin/AdminRevisions.svelte')
  ),
  [ids.media]: screen(() => import('../components/admin/AdminMedia.svelte')),
  [ids.brand]: screen(() => import('../components/admin/AdminBrand.svelte')),
  [ids.theme]: screen(() => import('../components/admin/AdminTheme.svelte')),
  [ids.seo]: screen(() => import('../components/admin/AdminSiteSeo.svelte')),
  [ids.navigation]: screen(
    () => import('../components/admin/AdminNavigation.svelte')
  ),
  [ids.languages]: screen(
    () => import('../components/admin/AdminLanguages.svelte')
  ),
  [ids.redirects]: screen(
    () => import('../components/admin/AdminRedirects.svelte')
  ),
  [ids.users]: screen(() => import('../components/admin/AdminUsers.svelte')),
  [ids.agentAccess]: screen(
    () => import('../components/admin/AdminAgentAccess.svelte')
  ),
  [ids.security]: screen(
    () => import('../components/admin/AdminSecurity.svelte')
  ),
  [ids.oauthConsent]: screen(
    () => import('../components/admin/AdminOAuthConsent.svelte')
  ),
  [ids.login]: screen(() => import('../components/admin/AdminLogin.svelte')),
  [ids.twoFactor]: screen(
    () => import('../components/admin/AdminTwoFactor.svelte')
  ),
  [ids.forgotPassword]: screen(
    () => import('../components/admin/AdminForgotPassword.svelte')
  ),
  [ids.resetPassword]: screen(
    () => import('../components/admin/AdminResetPassword.svelte')
  ),
  [ids.changePassword]: screen(
    () => import('../components/admin/AdminChangePassword.svelte')
  )
};

/**
 * The universal `load` of `admin/[...path]/+page.ts`. Pass the components of
 * module screens the installation mounts; they are keyed by contribution id.
 */
export function createAdminScreenLoad(components: AdminScreenComponents = {}) {
  const all: AdminScreenComponents = {
    ...engineAdminScreenComponents,
    ...components
  };
  return async <TData extends { adminScreen: string }>({
    data
  }: {
    data: TData;
  }): Promise<TData & { adminScreenComponent: AdminScreenComponent }> => {
    const loader = all[data.adminScreen];
    if (!loader) {
      throw new Error(
        `No component is registered for administration screen "${data.adminScreen}".`
      );
    }
    return { ...data, adminScreenComponent: (await loader()).default };
  };
}
