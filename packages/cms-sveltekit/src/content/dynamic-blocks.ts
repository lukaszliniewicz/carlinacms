import type { Locale } from '@carlinacms/core/content-types';
import { fallbackLocaleMessages } from '@carlinacms/sveltekit/i18n/messages';

export type ManagedBlockKind = string;

export function managedBlock(
  kind: ManagedBlockKind,
  locale: Locale,
  label = kind
): string {
  const messages = fallbackLocaleMessages(locale);
  return `<section class="dynamic-content-block content-block-${kind}" data-content-block="${kind}" data-label="${label}"><strong>${label}</strong><p>${messages.managedPageSection}</p></section>`;
}

export function splitAtManagedBlock(
  html: string,
  kind: ManagedBlockKind
): { before: string; after: string } | null {
  const pattern = new RegExp(
    `<section\\b(?=[^>]*\\bdata-content-block=(?:"${kind}"|'${kind}'))[^>]*>[\\s\\S]*?<\\/section>`,
    'i'
  );
  const match = pattern.exec(html);
  if (!match) return null;
  return {
    before: html.slice(0, match.index),
    after: html.slice(match.index + match[0].length)
  };
}
