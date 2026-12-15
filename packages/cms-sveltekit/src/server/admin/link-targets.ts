import { getAllPages } from '@carlinacms/sveltekit/server/content/repository';
import { getSiteLocale } from '@carlinacms/sveltekit/server/locale';
import { requireEditor } from '@carlinacms/sveltekit/server/permissions';
import { localizedPath } from '@carlinacms/sveltekit/seo';

/** A published page an editor can link to. */
export interface LinkTarget {
  readonly id: string;
  readonly title: string;
  readonly href: string;
}

/**
 * The published pages of one language, for the link dialog's page picker.
 * Only published pages are offered, since a link to any other page would
 * fail for visitors.
 */
export async function listLinkTargets(event: { locals: App.Locals; url: URL }) {
  requireEditor(event.locals);
  const locale = event.url.searchParams.get('locale') ?? '';
  if (!locale || !(await getSiteLocale(locale, { includeDrafts: true })))
    return Response.json(
      { message: 'Unknown configured locale.' },
      { status: 400 }
    );
  const pages = await getAllPages(locale);
  const targets: LinkTarget[] = pages
    .filter((page) => page.isLive !== false)
    .map((page) => ({
      id: page.id,
      title: page.h1,
      href: localizedPath(page)
    }))
    .sort((left, right) => left.title.localeCompare(right.title, locale));
  return Response.json({ pages: targets });
}
