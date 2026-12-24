import {
  structuredValue,
  type StructuredContentPayload,
  type StructuredLinkValue
} from '@carlinacms/core/editable-surfaces';

/** The line below a page's introduction and its optional call to action. */
export const northstarPageIntroSurfaceId = 'northstar.page-intro';

export interface NorthstarPageIntro {
  eyebrow?: string;
  callToAction?: StructuredLinkValue;
}

const eyebrows: Record<string, string> = {
  en: 'Calm collaboration',
  de: 'Ruhige Zusammenarbeit'
};

/** Adds the seeded page introduction to a page's structured content. */
export function withPageIntro(
  locale: string,
  content?: StructuredContentPayload,
  callToAction?: StructuredLinkValue
): StructuredContentPayload {
  return {
    formatVersion: 1,
    surfaces: {
      ...(content?.surfaces ?? {}),
      [northstarPageIntroSurfaceId]: {
        schemaVersion: 1,
        values: {
          eyebrow: eyebrows[locale] ?? eyebrows.en,
          ...(callToAction ? { 'call-to-action': { ...callToAction } } : {})
        }
      }
    }
  };
}

const isLink = (value: unknown): value is StructuredLinkValue =>
  Boolean(
    value &&
    typeof value === 'object' &&
    typeof (value as { href?: unknown }).href === 'string' &&
    (value as { href: string }).href.trim()
  );

export function readPageIntro(
  content?: StructuredContentPayload
): NorthstarPageIntro {
  const eyebrow = structuredValue(
    content,
    northstarPageIntroSurfaceId,
    'eyebrow'
  );
  const callToAction = structuredValue(
    content,
    northstarPageIntroSurfaceId,
    'call-to-action'
  );
  return {
    ...(typeof eyebrow === 'string' && eyebrow.trim() ? { eyebrow } : {}),
    ...(isLink(callToAction) ? { callToAction } : {})
  };
}
