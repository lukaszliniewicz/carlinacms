import { topLevelElements } from '@carlinacms/core/block-markup';
import type { LocaleCode } from '@carlinacms/core/content-types';
import { isDataBlockElement } from '@carlinacms/core/data-blocks';
import { fallbackLocaleMessages } from '@carlinacms/sveltekit/i18n/messages';

export type ManagedBlockKind = string;

export function managedBlock(
  kind: ManagedBlockKind,
  locale: LocaleCode,
  label = kind
): string {
  const messages = fallbackLocaleMessages(locale);
  return `<section class="dynamic-content-block content-block-${kind}" data-content-block="${kind}" data-label="${label}"><strong>${label}</strong><p>${messages.managedPageSection}</p></section>`;
}

export function splitAtManagedBlock(
  html: string,
  kind: ManagedBlockKind
): { before: string; after: string } | null {
  // Attributes are tokenised, so a data block whose field text mentions
  // data-content-block is never taken for the managed section.
  const element = topLevelElements(html).find(
    (candidate) =>
      candidate.tagName === 'section' &&
      candidate.attributes['data-content-block'] === kind &&
      !isDataBlockElement(candidate.tagName, candidate.attributes)
  );
  if (!element) return null;
  return {
    before: html.slice(0, element.start),
    after: html.slice(element.end)
  };
}
