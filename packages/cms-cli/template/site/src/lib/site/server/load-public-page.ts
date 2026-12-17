import { building } from '$app/environment';
import { error, redirect, type Cookies } from '@sveltejs/kit';
import {
  getPage,
  getPageVariants
} from '@carlinacms/sveltekit/server/content/repository';
import { resolveEditMode } from '@carlinacms/sveltekit/server/edit-mode';
import { getSiteConfiguration } from '@carlinacms/sveltekit/server/locale';
import { localizedPath } from '@carlinacms/sveltekit/seo';
import { projectAnonymousPublicData } from '@carlinacms/sveltekit/server/public-data';
import { isDataBlock } from '@carlinacms/core/data-blocks';
import '$lib/site/application';
import { siteCmsRegistry } from '../registry';
import { applicationRuntime } from './application-runtime';
import { withStaticMedia } from './static-media';
import { staticTier } from './tier';

export async function loadPublicPage(
  locale: string,
  slug: string,
  request: {
    locals: App.Locals;
    url: URL;
    cookies: Cookies;
  }
) {
  // A prerendered page has no visitor: no session, no query string.
  const editMode = building
    ? false
    : resolveEditMode(request.locals.user, request.url, request.cookies);
  const loaded = await getPage(locale, { slug }, editMode);
  if (!loaded) error(404, 'Page not found.');
  const decorated = await applicationRuntime.decoratePage(loaded);
  const page = staticTier ? withStaticMedia(decorated) : decorated;
  if (page.href && page.href !== request.url.pathname) {
    redirect(308, `${localizedPath(page)}${editMode ? '?edit=1' : ''}`);
  }
  const variants = await getPageVariants(page.pageGroupId, editMode).then(
    (items) => applicationRuntime.decoratePages(items)
  );
  const alternates = variants.filter((variant) => variant.id !== page.id);
  const requestedTarget = building
    ? null
    : request.url.searchParams.get('target');
  const alternate =
    alternates.find((variant) => variant.locale === requestedTarget) ??
    variants.find((variant) => variant.id === page.sourcePageId) ??
    alternates[0];
  const translationRequested =
    editMode && request.url.searchParams.get('translate') === '1';
  if (
    translationRequested &&
    !page.sourcePageId &&
    alternate?.sourcePageId === page.id
  ) {
    redirect(303, `${localizedPath(alternate)}?edit=1&translate=1`);
  }
  const configuration = await getSiteConfiguration();
  const modules = await applicationRuntime.resolvePageModules({
    page,
    editMode,
    primaryLocale: configuration.primaryLocale
  });
  const editableSurfaces = siteCmsRegistry.getEditableSurfacesFor(
    'page',
    page.kind
  );
  const editorProfile = siteCmsRegistry.getPageEditorProfile('page', page.kind);
  const data = {
    page,
    alternate,
    alternates,
    variants,
    modules,
    editableSurfaces,
    editorProfile,
    editMode,
    translationMode: Boolean(
      translationRequested && page.sourcePageId && alternate
    ),
    isAdmin: String(request.locals.user?.role ?? '')
      .split(',')
      .includes('admin'),
    canPublish: String(request.locals.user?.role ?? '')
      .split(',')
      .some((role) => role === 'admin' || role === 'publisher'),
    // Editor-only: the anonymous projector also strips this key, but a
    // signed-in editor's frontend edit view reads it from the load data.
    ...(request.locals.user
      ? {
          interfaceLanguage: request.locals.interfaceLanguage,
          // The site's data blocks, for the body's palette and form.
          dataBlocks: siteCmsRegistry.blocks.filter(isDataBlock)
        }
      : {})
  };
  return request.locals.user ? data : projectAnonymousPublicData(data);
}
