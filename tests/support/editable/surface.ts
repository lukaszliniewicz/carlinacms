import type { EditableSurfaceDefinition } from '@carlinacms/core/editable-surfaces';

const capabilities = (
  overrides: Partial<
    Record<'value' | 'visibility' | 'order' | 'count', boolean>
  > = {}
) => ({
  value: true,
  visibility: false,
  order: false,
  count: false,
  ...overrides
});
const permissions = { read: 'public', write: 'editor' } as const;

/** A surface with one field of every kind a primitive edits, plus two the
 * harness page does not show. */
export const testSurface = {
  id: 'test.surface',
  moduleId: 'test',
  schemaVersion: 1,
  label: 'Test surface',
  description: 'Fields for the edit primitive tests.',
  appliesTo: { contentTypeId: 'page', pageKinds: ['standard'] },
  fields: [
    {
      path: 'label',
      kind: 'text',
      label: 'Label',
      maxLength: 40,
      localization: 'localized',
      capabilities: capabilities(),
      permissions
    },
    {
      path: 'link',
      kind: 'link',
      label: 'Call to action',
      requireLabel: true,
      localization: 'localized',
      capabilities: capabilities(),
      permissions
    },
    {
      path: 'image',
      kind: 'media',
      label: 'Image',
      localization: 'shared',
      capabilities: capabilities(),
      permissions
    },
    {
      path: 'note',
      kind: 'text',
      label: 'Note',
      localization: 'localized',
      capabilities: capabilities({ visibility: true }),
      permissions
    },
    {
      path: 'extra',
      kind: 'text',
      label: 'Extra',
      localization: 'localized',
      capabilities: capabilities(),
      permissions
    },
    {
      path: 'cards',
      kind: 'collection',
      label: 'Cards',
      itemLabel: 'Card',
      minItems: 1,
      maxItems: 4,
      localization: 'localized',
      capabilities: capabilities({ order: true, count: true }),
      permissions,
      fields: [
        {
          path: 'title',
          kind: 'text',
          label: 'Title',
          localization: 'localized',
          capabilities: capabilities(),
          permissions
        },
        {
          path: 'subtitle',
          kind: 'text',
          label: 'Subtitle',
          localization: 'localized',
          capabilities: capabilities(),
          permissions
        }
      ]
    }
  ]
} as const satisfies EditableSurfaceDefinition;

/** A surface laid out like a real site: a layout choice, formatted text, a
 * fixed list and a slider whose slides also show as thumbnails. */
export const layoutSurface = {
  id: 'test.layout',
  moduleId: 'test',
  schemaVersion: 1,
  label: 'Layout surface',
  description: 'Fields for the site layout tests.',
  appliesTo: { contentTypeId: 'page', pageKinds: ['standard'] },
  fields: [
    {
      path: 'layout',
      kind: 'enum',
      label: 'Layout',
      options: [
        { value: 'wide', label: 'Wide' },
        { value: 'narrow', label: 'Narrow' }
      ],
      localization: 'shared',
      capabilities: capabilities(),
      permissions
    },
    {
      path: 'story',
      kind: 'rich-text',
      label: 'Story',
      localization: 'localized',
      capabilities: capabilities(),
      permissions
    },
    {
      path: 'facts',
      kind: 'collection',
      label: 'Facts',
      itemLabel: 'Fact',
      localization: 'localized',
      capabilities: capabilities(),
      permissions,
      fields: [
        {
          path: 'value',
          kind: 'text',
          label: 'Value',
          localization: 'localized',
          capabilities: capabilities(),
          permissions
        }
      ]
    },
    {
      path: 'slides',
      kind: 'collection',
      label: 'Slides',
      itemLabel: 'Slide',
      maxItems: 5,
      localization: 'localized',
      capabilities: capabilities({ order: true, count: true }),
      permissions,
      fields: [
        {
          path: 'caption',
          kind: 'text',
          label: 'Caption',
          localization: 'localized',
          capabilities: capabilities(),
          permissions
        }
      ]
    }
  ]
} as const satisfies EditableSurfaceDefinition;
