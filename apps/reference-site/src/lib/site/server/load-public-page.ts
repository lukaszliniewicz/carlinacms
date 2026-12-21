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
import '#lib/site/application.ts';
import { northstarCmsRegistry } from '../registry';
import { northstarApplicationRuntime } from './application-runtime';
import { loadHomeCollections } from './home-collections';

export async function loadPublicPage(
  locale: string,
  slug: string,
  request: {
    locals: App.Locals;
    url: URL;
    cookies: Cookies;
  }
) {
  const editMode = resolveEditMode(
    request.locals.user,
    request.url,
    request.cookies
  );
  const loaded = await getPage(locale, { slug }, editMode);
  if (!loaded) error(404, 'Page not found.');
  const page = await northstarApplicationRuntime.decoratePage(loaded);
  if (page.href && page.href !== request.url.pathname) {
    redirect(308, `${localizedPath(page)}${editMode ? '?edit=1' : ''}`);
  }
  const variants = await getPageVariants(page.pageGroupId, editMode).then(
    (items) => northstarApplicationRuntime.decoratePages(items)
  );
  const alternates = variants.filter((variant) => variant.id !== page.id);
  const requestedTarget = request.url.searchParams.get('target');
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
  const modules = await northstarApplicationRuntime.resolvePageModules({
    page,
    editMode,
    primaryLocale: configuration.primaryLocale
  });
  const editableSurfaces = northstarCmsRegistry.getEditableSurfacesFor(
    'page',
    page.kind
  );
  const editorProfile = northstarCmsRegistry.getPageEditorProfile(
    'page',
    page.kind
  );
  // The home page lists the site's collections below its body.
  const collections = page.slug
    ? undefined
    : await loadHomeCollections(page.locale);
  const data = {
    page,
    ...(collections ? { collections } : {}),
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
          dataBlocks: northstarCmsRegistry.blocks.filter(isDataBlock)
        }
      : {})
  };
  return request.locals.user ? data : projectAnonymousPublicData(data);
}
