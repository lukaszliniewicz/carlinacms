import type { CmsModule } from '@carlinacms/core/cms-registry';
import { northstarCallToActionBlock } from './blocks';
import { northstarCollections } from './collections';
import { featureStructuredContent } from './features';

export const northstarSiteModule = {
  id: 'northstar',
  label: 'Northstar site',
  version: '1.0.0',
  engineVersion: '^0.15.0',
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  pageEditorProfiles: [
    {
      id: 'northstar.feature-overview-editor',
      moduleId: 'northstar',
      label: 'Feature overview editor',
      description:
        'The Northstar feature layout renders page copy, body blocks, SEO, and structured cards but owns hero presentation in code.',
      appliesTo: {
        contentTypeId: 'page',
        pageKinds: ['feature-overview']
      },
      fields: {
        hero: false,
        // The hero renders northstar.page-intro's label instead.
        eyebrow: false
      },
      creation: {
        label: 'Feature overview',
        labels: {
          de: 'Funktionsübersicht',
          pl: 'Przegląd funkcji'
        },
        description:
          'A feature layout with numbered cards below the page copy, and no hero image.',
        // The three cards are fixed, so a new page starts with them to edit.
        initialStructuredContent: featureStructuredContent('en')
      },
      // The feature layout keeps its body to running text, section headings
      // and calls to action; the cards carry the rest.
      allowedBlocks: ['paragraph', 'heading-2', 'call-to-action'],
      agentGuidance:
        'Do not change hero media or heroVariant for feature-overview pages because the public layout does not render those fields. The body allows paragraphs, level-2 headings and calls to action only. Edit the label above the heading through the Northstar page-introduction surface, not the core eyebrow field.'
    },
    {
      id: 'northstar.standard-page-editor',
      moduleId: 'northstar',
      label: 'Standard page editor',
      description:
        'The regular page layout, whose label above the heading is edited through the Northstar page-introduction surface.',
      appliesTo: {
        contentTypeId: 'page',
        pageKinds: ['standard']
      },
      fields: {
        // The hero renders northstar.page-intro's label instead.
        eyebrow: false
      },
      agentGuidance:
        'Edit the label above the heading through the Northstar page-introduction surface, not the core eyebrow field.'
    }
  ],
  editableSurfaces: [
    {
      id: 'northstar.feature-cards',
      moduleId: 'northstar',
      schemaVersion: 1,
      label: 'Feature cards',
      labels: { de: 'Funktionskarten', pl: 'Karty funkcji' },
      description: 'The three cards on the feature overview.',
      descriptions: {
        de: 'Die drei Karten der Funktionsübersicht.',
        pl: 'Trzy karty na stronie przeglądu funkcji.'
      },
      appliesTo: {
        contentTypeId: 'page',
        pageKinds: ['feature-overview']
      },
      translationGuidance:
        'Keep card IDs aligned with the source locale. Translate titles and descriptions; card numbers are shared.',
      agentGuidance:
        'The implementation fixes card count but permits reordering. Preserve every stable card ID.',
      fields: [
        {
          path: 'label',
          kind: 'text',
          label: 'Accessible section label',
          labels: {
            de: 'Bezeichnung für Screenreader',
            pl: 'Etykieta sekcji dla czytników ekranu'
          },
          required: true,
          maxLength: 120,
          localization: 'localized',
          capabilities: {
            value: true,
            visibility: false,
            order: false,
            count: false
          },
          permissions: {
            read: 'public',
            write: 'editor'
          }
        },
        {
          path: 'cards',
          kind: 'collection',
          label: 'Feature cards',
          labels: { de: 'Funktionskarten', pl: 'Karty funkcji' },
          itemLabel: 'Feature card',
          itemLabels: { de: 'Funktionskarte', pl: 'Karta funkcji' },
          required: true,
          minItems: 3,
          maxItems: 3,
          localization: 'localized',
          capabilities: {
            value: true,
            visibility: false,
            order: true,
            count: false
          },
          permissions: {
            read: 'public',
            write: 'editor'
          },
          translationGuidance:
            'Translate each card against the item with the same stable ID.',
          fields: [
            {
              path: 'number',
              kind: 'text',
              label: 'Number',
              labels: { de: 'Nummer', pl: 'Numer' },
              required: true,
              maxLength: 2,
              localization: 'shared',
              capabilities: {
                value: true,
                visibility: false,
                order: false,
                count: false
              },
              permissions: {
                read: 'public',
                write: 'admin'
              }
            },
            {
              path: 'title',
              kind: 'text',
              label: 'Title',
              labels: { de: 'Titel', pl: 'Tytuł' },
              required: true,
              maxLength: 80,
              localization: 'localized',
              capabilities: {
                value: true,
                visibility: false,
                order: false,
                count: false
              },
              permissions: {
                read: 'public',
                write: 'editor'
              }
            },
            {
              path: 'description',
              kind: 'text',
              label: 'Description',
              labels: { de: 'Beschreibung', pl: 'Opis' },
              required: true,
              multiline: true,
              maxLength: 240,
              localization: 'localized',
              capabilities: {
                value: true,
                visibility: false,
                order: false,
                count: false
              },
              permissions: {
                read: 'public',
                write: 'editor'
              }
            }
          ]
        }
      ]
    },
    {
      id: 'northstar.page-intro',
      moduleId: 'northstar',
      schemaVersion: 1,
      label: 'Page introduction',
      labels: { de: 'Seiteneinleitung', pl: 'Wprowadzenie strony' },
      description:
        'The short label above the page heading and an optional call to action below the introduction.',
      descriptions: {
        de: 'Die kurze Bezeichnung über der Seitenüberschrift und ein optionaler Handlungsaufruf unter der Einleitung.',
        pl: 'Krótka etykieta nad nagłówkiem strony i opcjonalne wezwanie do działania pod wprowadzeniem.'
      },
      appliesTo: {
        contentTypeId: 'page',
        pageKinds: ['standard', 'feature-overview']
      },
      translationGuidance:
        'Translate the label and the link text. Point the link at the page in the same language.',
      agentGuidance:
        'Keep the label to a few words. Link to pages on this site with a path such as /en/features.',
      fields: [
        {
          path: 'eyebrow',
          kind: 'text',
          label: 'Label above the heading',
          labels: {
            de: 'Bezeichnung über der Überschrift',
            pl: 'Etykieta nad nagłówkiem'
          },
          maxLength: 48,
          localization: 'localized',
          capabilities: {
            value: true,
            visibility: false,
            order: false,
            count: false
          },
          permissions: {
            read: 'public',
            write: 'editor'
          }
        },
        {
          path: 'call-to-action',
          kind: 'link',
          label: 'Call to action',
          labels: { de: 'Handlungsaufruf', pl: 'Wezwanie do działania' },
          requireLabel: true,
          allowedSchemes: ['internal', 'https', 'mailto'],
          localization: 'localized',
          capabilities: {
            value: true,
            visibility: false,
            order: false,
            count: false
          },
          permissions: {
            read: 'public',
            write: 'editor'
          }
        }
      ]
    }
  ],
  blocks: [
    {
      id: 'northstar.feature-grid',
      moduleId: 'northstar',
      kind: 'feature-grid',
      schemaVersion: 1,
      label: 'Feature grid',
      labels: {
        en: 'Feature grid',
        de: 'Funktionsübersicht',
        pl: 'Przegląd funkcji'
      },
      description:
        'Legacy placeholder retained so previously seeded pages keep rendering during structured-surface adoption.',
      managed: true,
      palette: {
        kind: 'featureGrid',
        category: 'Managed'
      },
      localizedFields: [],
      mediaRoles: [],
      structuralCapabilities: {
        insert: true,
        remove: true,
        reorder: true,
        duplicate: false,
        children: 'fixed'
      },
      adapters: {
        renderer: 'northstar.feature-grid',
        editor: 'northstar.feature-grid'
      },
      authoring: {
        configurable: false,
        fields: {
          placement: 'This marker places the legacy managed feature grid.'
        },
        constraints: [
          'Keep data-content-block="feature-grid", data-locale, and data-block-id unchanged.'
        ],
        workflow: [
          'Use the northstar.feature-cards editable surface for current feature content.'
        ]
      },
      translationGuidance:
        'New feature pages use the editable surface. This marker remains only for compatible reads.',
      agentGuidance:
        'Do not edit legacy marker content; manage the registered feature-card surface instead.'
    },
    northstarCallToActionBlock
  ],
  collections: northstarCollections,
  contributions: [
    {
      id: 'northstar.route.home',
      moduleId: 'northstar',
      kind: 'public-route',
      description: 'Northstar product landing page.',
      path: '/:locale',
      methods: ['GET']
    },
    {
      id: 'northstar.block.feature-grid',
      moduleId: 'northstar',
      kind: 'managed-block',
      description: 'Site-owned product feature cards.'
    },
    {
      id: 'northstar.locale.readiness',
      moduleId: 'northstar',
      kind: 'locale-readiness',
      description: 'Localized feature-card coverage.'
    }
  ]
} as const satisfies CmsModule;
