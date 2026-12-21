import { getContext, setContext } from 'svelte';
import {
  contentRendererLabels,
  type LocaleMessages
} from '@carlinacms/sveltekit/i18n/messages';

export type ContentRendererLabels = ReturnType<typeof contentRendererLabels>;

const contentRendererLabelsKey = Symbol('carlinacms.content-renderer-labels');

/**
 * Gives every `ContentRenderer` below this component the media viewer, code
 * and diagram labels of the page's language, so a body rendered through
 * `EditableRichText` or a site component speaks the page's language without
 * passing labels down. Call it in the locale layout with a getter, which
 * keeps the labels current when the language changes.
 */
export function setContentRendererMessages(
  messages: () => LocaleMessages | undefined
): void {
  setContext(contentRendererLabelsKey, () => {
    const current = messages();
    return current ? contentRendererLabels(current) : undefined;
  });
}

export function contentRendererLabelsFromContext():
  (() => ContentRendererLabels | undefined) | undefined {
  return getContext<(() => ContentRendererLabels | undefined) | undefined>(
    contentRendererLabelsKey
  );
}
