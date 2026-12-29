import type { PageContent } from '@carlinacms/core/content-types';
import type { CmsRegistry } from '@carlinacms/core/cms-registry';
import {
  cleanSubmittedRichText,
  markupWarnings,
  type MarkupWarning
} from './removed-markup';
import { normalizeStructuredContent } from './structured-content';

type SeededPage = Pick<
  PageContent,
  'locale' | 'slug' | 'kind' | 'bodyHtml' | 'structuredContent'
>;

/**
 * Seeded markup that no registered block declares, one line per block. A seed
 * writes pages as they are, but the first edit of such a block would take its
 * layout away, so the seed says so while the author can still declare it.
 */
export function seededMarkupProblems(
  pages: readonly SeededPage[],
  registry: Pick<CmsRegistry, 'getEditableSurfacesFor'>
): string[] {
  return pages.flatMap((page) => {
    const warnings: MarkupWarning[] = markupWarnings(
      cleanSubmittedRichText(page.bodyHtml).removed
    );
    normalizeStructuredContent(
      page.structuredContent,
      registry.getEditableSurfacesFor('page', page.kind),
      (html, _path, field) => {
        const { removed } = cleanSubmittedRichText(html);
        warnings.push(...markupWarnings(removed, field.label));
        return html;
      }
    );
    return warnings.map(
      ({ message }) => `/${page.locale}/${page.slug}: ${message}`
    );
  });
}

/** Prints what `seededMarkupProblems` finds. It never stops the seed. */
export function reportSeededMarkup(
  pages: readonly SeededPage[],
  registry: Pick<CmsRegistry, 'getEditableSurfacesFor'>
): void {
  const problems = seededMarkupProblems(pages, registry);
  if (!problems.length) return;
  console.warn(
    [
      'Some seeded markup would be lost when an editor or an agent changes the block it is in:',
      ...problems.map((problem) => `  ${problem}`),
      'Declare it in the `markup` of a registered block, or make the section a data block.'
    ].join('\n')
  );
}
