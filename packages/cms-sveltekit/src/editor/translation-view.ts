import type { PageContent } from '@carlinacms/core/content-types';
import { localizedPath } from '@carlinacms/sveltekit/seo';

export function findTranslationTarget(
  page: PageContent,
  alternate?: PageContent
) {
  if (page.sourcePageId) return page;
  return alternate?.sourcePageId === page.id ? alternate : undefined;
}

export function frontendTranslationHref(target?: PageContent) {
  if (!target) return undefined;
  return `${localizedPath(target)}?edit=1&translate=1#translation-workspace`;
}

export function adminEditorHref(page: PageContent, translationMode = false) {
  return `/admin/edit/${page.locale}/${page.slug || '_home'}${translationMode ? '?translation=1#translation-workspace' : ''}`;
}

export function isPairedFrontendTranslationView(
  editMode: boolean,
  translationMode: boolean,
  page: PageContent,
  alternate?: PageContent
) {
  return Boolean(editMode && translationMode && page.sourcePageId && alternate);
}
