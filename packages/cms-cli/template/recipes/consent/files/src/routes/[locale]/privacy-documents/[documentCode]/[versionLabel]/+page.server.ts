import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import type { ConsentCatalogueCode } from '@carlinacms/module-consent/types';
import {
  isConsentNoticeDocumentCode,
  isConsentNoticeVersionLabel
} from '@carlinacms/module-consent/server/presentation-readiness';
import { siteComposition } from '$lib/site/server/composition';
import { consent } from '$lib/site/server/selected-contributions';

function validRouteSegment(
  value: unknown,
  pattern: RegExp,
  maxLength: number
): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maxLength &&
    value.trim() === value &&
    // eslint-disable-next-line no-control-regex -- Intentional validator rejects control bytes; preserve the exact input grammar.
    !/[\u0000-\u001f\u007f]/u.test(value) &&
    pattern.test(value)
  );
}

function notFound(): never {
  throw error(404, 'Not found.');
}

export const load = (async ({ params }) => {
  const locale = params.locale;
  const documentCode = params.documentCode;
  const versionLabel = params.versionLabel;

  if (
    !validRouteSegment(locale, /^[a-z][a-z0-9-]{0,34}$/u, 35) ||
    !isConsentNoticeDocumentCode(documentCode) ||
    !isConsentNoticeVersionLabel(versionLabel)
  ) {
    return notFound();
  }

  const result = await siteComposition
    .services(consent)
    .evidence.readPublishedDocumentVersion({
      documentCode: documentCode as ConsentCatalogueCode,
      versionLabel,
      locale
    });

  if (!result.ok) {
    // A storage failure is the only condition that may disclose an operational
    // error. Draft, future, retired, missing, and unavailable localizations
    // all deliberately have the same public 404 response.
    if (result.status === 503 && result.code === 'unavailable') {
      throw error(503, 'Legal document storage is unavailable.');
    }
    return notFound();
  }

  if (
    result.data.documentCode !== documentCode ||
    result.data.versionLabel !== versionLabel ||
    result.data.locale !== locale
  ) {
    return notFound();
  }

  return {
    document: {
      documentCode: result.data.documentCode,
      versionLabel: result.data.versionLabel,
      locale: result.data.locale,
      title: result.data.title,
      bodyHtml: result.data.bodyHtml
    }
  };
}) satisfies PageServerLoad;
