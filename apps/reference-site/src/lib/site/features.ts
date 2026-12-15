import type { StructuredContentPayload } from '@carlinacms/core/editable-surfaces';

export interface NorthstarFeature {
  id: string;
  number: string;
  title: string;
  description: string;
}

export const northstarFeatureSurfaceId = 'northstar.feature-cards';

export const northstarFeatures: Record<string, readonly NorthstarFeature[]> = {
  en: [
    {
      id: 'decisions',
      number: '01',
      title: 'Decisions stay visible',
      description:
        'Capture the reasoning behind a choice next to the work it affects.'
    },
    {
      id: 'rhythm',
      number: '02',
      title: 'A calmer weekly rhythm',
      description:
        'Turn scattered updates into one concise view of progress and blockers.'
    },
    {
      id: 'handoffs',
      number: '03',
      title: 'Context survives handoffs',
      description:
        'Give collaborators enough history to continue without another meeting.'
    }
  ],
  de: [
    {
      id: 'decisions',
      number: '01',
      title: 'Entscheidungen bleiben sichtbar',
      description:
        'Die Gründe für eine Entscheidung stehen direkt neben der betroffenen Arbeit.'
    },
    {
      id: 'rhythm',
      number: '02',
      title: 'Ein ruhigerer Wochenrhythmus',
      description:
        'Verstreute Updates werden zu einem klaren Überblick über Fortschritt und Hindernisse.'
    },
    {
      id: 'handoffs',
      number: '03',
      title: 'Kontext überlebt Übergaben',
      description:
        'Mitarbeitende erhalten genug Vorgeschichte, um ohne weiteres Meeting fortzufahren.'
    }
  ]
};

export function featuresForLocale(locale: string) {
  return northstarFeatures[locale] ?? northstarFeatures.en;
}

export function featureStructuredContent(
  locale: string
): StructuredContentPayload {
  return {
    formatVersion: 1,
    surfaces: {
      [northstarFeatureSurfaceId]: {
        schemaVersion: 1,
        values: {
          label: locale === 'de' ? 'Funktionsübersicht' : 'Feature grid',
          cards: featuresForLocale(locale).map((feature) => ({
            ...feature
          }))
        }
      }
    }
  };
}
