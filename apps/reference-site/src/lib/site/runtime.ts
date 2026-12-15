import type {
  ApplicationModuleRuntime,
  ModuleLocaleReadinessContribution
} from '@carlinacms/core/application-runtime';
import { structuredValue } from '@carlinacms/core/editable-surfaces';
import {
  featuresForLocale,
  northstarFeatures,
  northstarFeatureSurfaceId,
  type NorthstarFeature
} from './features';

function structuredFeatures(
  value: unknown
): readonly NorthstarFeature[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value.filter((item): item is NorthstarFeature => {
    if (!item || typeof item !== 'object') return false;
    const candidate = item as Record<string, unknown>;
    return (
      typeof candidate.id === 'string' &&
      typeof candidate.number === 'string' &&
      typeof candidate.title === 'string' &&
      typeof candidate.description === 'string'
    );
  });
  return items.length === value.length ? items : undefined;
}

export const northstarSiteRuntime = {
  moduleId: 'northstar',

  async resolvePageData({ page }) {
    const legacyMarker = page.bodyHtml.includes(
      'data-content-block="feature-grid"'
    );
    if (page.kind !== 'feature-overview' && !legacyMarker) {
      return undefined;
    }
    const storedItems = structuredFeatures(
      structuredValue(
        page.structuredContent,
        northstarFeatureSurfaceId,
        'cards'
      )
    );
    const storedLabel = structuredValue(
      page.structuredContent,
      northstarFeatureSurfaceId,
      'label'
    );
    return {
      featureGrid: {
        kind: 'feature-grid',
        legacyMarker,
        label:
          typeof storedLabel === 'string'
            ? storedLabel
            : page.locale === 'de'
              ? 'Funktionsübersicht'
              : 'Feature grid',
        items: storedItems ?? featuresForLocale(page.locale)
      }
    };
  },

  async publicPaths() {
    return ['/en', '/de'];
  },

  async localeReadiness(locale): Promise<ModuleLocaleReadinessContribution> {
    const available = northstarFeatures[locale]?.length ?? 0;
    return {
      moduleId: 'northstar',
      coverageKey: 'northstarFeatures',
      coverage: { available, expected: 3 },
      blocking: available !== 3,
      missing: available === 3 ? [] : ['northstarFeatureTranslations']
    };
  }
} satisfies ApplicationModuleRuntime;
