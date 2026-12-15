import { describe, expect, it } from 'vitest';
import {
  cloneStructuredContentForTranslation,
  projectStructuredContent,
  structuredValue,
  validateEditableSurfaceDefinition,
  validateStructuredContent,
  type EditableFieldCapabilities,
  type EditableSurfaceDefinition,
  type StructuredContentPayload
} from '@carlinacms/core/editable-surfaces';

const editable = {
  value: true,
  visibility: false,
  order: false,
  count: false
} as const satisfies EditableFieldCapabilities;

const fixed = {
  value: false,
  visibility: false,
  order: false,
  count: false
} as const satisfies EditableFieldCapabilities;

const surface = {
  id: 'example.feature-cards',
  moduleId: 'example',
  schemaVersion: 1,
  label: 'Feature cards',
  description: 'Content rendered by the implementation feature grid.',
  appliesTo: {
    contentTypeId: 'page',
    pageKinds: ['feature-overview']
  },
  fields: [
    {
      path: 'heading',
      kind: 'text',
      label: 'Heading',
      required: true,
      maxLength: 80,
      localization: 'localized',
      capabilities: {
        ...editable,
        visibility: true
      },
      permissions: { read: 'public', write: 'editor' }
    },
    {
      path: 'intro',
      kind: 'rich-text',
      label: 'Introduction',
      localization: 'inherited',
      capabilities: editable,
      permissions: { read: 'public', write: 'editor' }
    },
    {
      path: 'layout',
      kind: 'enum',
      label: 'Layout',
      localization: 'shared',
      capabilities: editable,
      permissions: { read: 'public', write: 'admin' },
      options: [
        { value: 'grid', label: 'Grid' },
        { value: 'list', label: 'List' }
      ]
    },
    {
      path: 'tracking-key',
      kind: 'text',
      label: 'Tracking key',
      localization: 'code-owned',
      capabilities: fixed,
      permissions: { read: 'admin', write: 'code' }
    },
    {
      path: 'cards',
      kind: 'collection',
      label: 'Cards',
      itemLabel: 'Card',
      minItems: 1,
      maxItems: 4,
      required: true,
      localization: 'localized',
      capabilities: {
        value: true,
        visibility: false,
        order: true,
        count: false
      },
      permissions: { read: 'public', write: 'editor' },
      fields: [
        {
          path: 'title',
          kind: 'text',
          label: 'Title',
          required: true,
          maxLength: 60,
          localization: 'localized',
          capabilities: editable,
          permissions: { read: 'public', write: 'editor' }
        },
        {
          path: 'destination',
          kind: 'link',
          label: 'Destination',
          localization: 'shared',
          capabilities: editable,
          permissions: { read: 'public', write: 'admin' },
          allowedSchemes: ['internal']
        },
        {
          path: 'artwork',
          kind: 'media',
          label: 'Artwork',
          localization: 'localized',
          capabilities: editable,
          permissions: { read: 'public', write: 'editor' },
          acceptedKinds: ['image'],
          requireAlt: true
        },
        {
          path: 'weight',
          kind: 'number',
          label: 'Weight',
          localization: 'shared',
          capabilities: editable,
          permissions: { read: 'editor', write: 'admin' },
          minimum: 0,
          maximum: 10,
          integer: true
        },
        {
          path: 'featured',
          kind: 'boolean',
          label: 'Featured',
          localization: 'shared',
          capabilities: editable,
          permissions: { read: 'public', write: 'admin' }
        },
        {
          path: 'internal-key',
          kind: 'text',
          label: 'Internal key',
          localization: 'code-owned',
          capabilities: fixed,
          permissions: { read: 'admin', write: 'code' }
        }
      ]
    }
  ]
} as const satisfies EditableSurfaceDefinition;

const source = {
  formatVersion: 1,
  surfaces: {
    'example.feature-cards': {
      schemaVersion: 1,
      values: {
        heading: 'Capabilities',
        intro: '<p>Source introduction.</p>',
        layout: 'grid',
        cards: [
          {
            id: 'local',
            title: 'Local workflow',
            destination: { href: '/local' },
            artwork: {
              mediaId: 'media-local',
              alt: 'Waveform'
            },
            weight: 1,
            featured: true
          },
          {
            id: 'api',
            title: 'API workflow',
            destination: { href: '/api' },
            artwork: {
              mediaId: 'media-api',
              decorative: true
            },
            weight: 2,
            featured: false
          }
        ]
      },
      visibility: { heading: true }
    }
  }
} satisfies StructuredContentPayload;

describe('editable surfaces', () => {
  it('accepts a complete fixed-layout field contract', () => {
    expect(() => validateEditableSurfaceDefinition(surface)).not.toThrow();
  });

  it('validates typed payloads and stable collection items', () => {
    const result = validateStructuredContent(source, [surface], {
      contentTypeId: 'page',
      pageKind: 'feature-overview',
      mode: 'publish'
    });

    expect(result).toEqual({ valid: true, issues: [] });
    expect(structuredValue(source, 'example.feature-cards', 'heading')).toBe(
      'Capabilities'
    );

    const invalid = structuredClone(source) as {
      surfaces: Record<
        string,
        {
          values: Record<string, unknown>;
        }
      >;
    };
    invalid.surfaces['example.feature-cards'].values.cards = [
      { id: 'same', title: 'One' },
      { id: 'same', title: 'Two' }
    ];

    const invalidResult = validateStructuredContent(invalid, [surface], {
      contentTypeId: 'page',
      pageKind: 'feature-overview',
      mode: 'publish'
    });
    expect(invalidResult.valid).toBe(false);
    expect(invalidResult.issues.map((issue) => issue.code)).toContain(
      'duplicate_collection_item_id'
    );
  });

  it('rejects undeclared payload and surface metadata', () => {
    const invalid = structuredClone(source) as any;
    invalid.internal = 'not declared';
    invalid.surfaces['example.feature-cards'].internal = true;

    const rootResult = validateStructuredContent(invalid, [surface], {
      contentTypeId: 'page',
      pageKind: 'feature-overview'
    });
    expect(rootResult.valid).toBe(false);

    delete invalid.internal;
    const surfaceResult = validateStructuredContent(invalid, [surface], {
      contentTypeId: 'page',
      pageKind: 'feature-overview'
    });
    expect(surfaceResult.valid).toBe(false);
    expect(surfaceResult.issues.map((issue) => issue.code)).toContain(
      'invalid_surface_payload'
    );
  });

  it('enforces numeric steps and exact link and media value shapes', () => {
    const constrainedSurface = structuredClone(surface) as any;
    const cards = constrainedSurface.fields.find(
      (field: { path: string }) => field.path === 'cards'
    );
    const weight = cards.fields.find(
      (field: { path: string }) => field.path === 'weight'
    );
    weight.step = 2;

    const invalid = structuredClone(source) as any;
    invalid.surfaces['example.feature-cards'].values.cards[0].weight = 3;
    invalid.surfaces[
      'example.feature-cards'
    ].values.cards[0].destination.label = 42;
    invalid.surfaces['example.feature-cards'].values.cards[1].destination.href =
      '//example.invalid';
    invalid.surfaces[
      'example.feature-cards'
    ].values.cards[0].artwork.decorative = 'no';

    const result = validateStructuredContent(invalid, [constrainedSurface], {
      contentTypeId: 'page',
      pageKind: 'feature-overview'
    });

    expect(result.valid).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining([
        'invalid_number',
        'invalid_link',
        'invalid_link_scheme',
        'invalid_media'
      ])
    );
  });

  it('keeps localized collections aligned by stable item ID', () => {
    const translation = structuredClone(source);
    const values = translation.surfaces['example.feature-cards'].values;
    values.heading = 'Funkcje';
    values.cards = [...values.cards].reverse();

    const result = validateStructuredContent(translation, [surface], {
      contentTypeId: 'page',
      pageKind: 'feature-overview',
      source
    });

    expect(result.valid).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toContain(
      'translation_collection_misaligned'
    );
  });

  it('enforces role and structural capabilities on mutations', () => {
    const changed = structuredClone(source);
    const values = changed.surfaces['example.feature-cards'].values;
    values.layout = 'list';
    values.cards = values.cards.slice(0, 1);

    const result = validateStructuredContent(changed, [surface], {
      contentTypeId: 'page',
      pageKind: 'feature-overview',
      actorRole: 'editor',
      current: source
    });

    expect(result.valid).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining([
        'field_not_editable',
        'collection_count_not_editable'
      ])
    );
  });

  it('enforces field and nested permissions when content is created', () => {
    const result = validateStructuredContent(source, [surface], {
      contentTypeId: 'page',
      pageKind: 'feature-overview',
      actorRole: 'editor'
    });

    expect(result.valid).toBe(false);
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'field_not_editable',
          path: 'example.feature-cards.layout'
        }),
        expect.objectContaining({
          code: 'field_not_editable',
          path: 'example.feature-cards.cards[local].weight'
        })
      ])
    );

    expect(
      validateStructuredContent(source, [surface], {
        contentTypeId: 'page',
        pageKind: 'feature-overview',
        actorRole: 'code'
      }).valid
    ).toBe(true);
  });

  it('does not bypass permissions by removing a whole surface', () => {
    const result = validateStructuredContent(
      {
        formatVersion: 1,
        surfaces: {}
      },
      [surface],
      {
        contentTypeId: 'page',
        pageKind: 'feature-overview',
        actorRole: 'editor',
        current: source
      }
    );

    expect(result.valid).toBe(false);
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'field_not_editable',
          path: 'example.feature-cards.layout'
        })
      ])
    );
  });

  it('stamps editor-safe params on its issues', () => {
    const invalid = structuredClone(source) as any;
    const values = invalid.surfaces['example.feature-cards'].values;
    delete values.heading;
    values.cards = [
      { title: 'No identifier' },
      { id: 'same', title: 'One' },
      { id: 'same', title: 'Two' }
    ];

    const result = validateStructuredContent(invalid, [surface], {
      contentTypeId: 'page',
      pageKind: 'feature-overview'
    });
    const byCode = (code: string) =>
      result.issues.find((issue) => issue.code === code);

    expect(byCode('required_field_missing')).toMatchObject({
      params: { label: 'Heading' }
    });
    expect(byCode('invalid_collection_item_id')).toMatchObject({
      params: { label: 'Card' }
    });
    // The duplicated identifier itself is never offered for display.
    expect(byCode('duplicate_collection_item_id')?.params).toBeUndefined();
  });

  it('leaves the schema version out of an invalid payload’s params', () => {
    const invalid = structuredClone(source) as any;
    invalid.surfaces['example.feature-cards'].schemaVersion = 99;

    const result = validateStructuredContent(invalid, [surface], {
      contentTypeId: 'page',
      pageKind: 'feature-overview'
    });

    const issue = result.issues.find(
      (entry) => entry.code === 'invalid_surface_payload'
    );
    expect(issue?.params).toEqual({ label: 'Feature cards' });
    // The expected version stays in the agent message, out of the params.
    expect(issue?.message).toContain('schema version 1');
  });

  it('stamps bounds and labels on length and collection issues', () => {
    const invalid = structuredClone(source) as any;
    const values = invalid.surfaces['example.feature-cards'].values;
    values.heading = 'x'.repeat(81);
    values.cards = [];

    const result = validateStructuredContent(invalid, [surface], {
      contentTypeId: 'page',
      pageKind: 'feature-overview'
    });
    const byCode = (code: string) =>
      result.issues.find((issue) => issue.code === code);

    expect(byCode('field_too_long')).toMatchObject({
      params: { label: 'Heading', maximum: 80 }
    });
    expect(byCode('collection_too_small')).toMatchObject({
      params: { label: 'Cards', minimum: 1 }
    });
  });

  it('names an undeclared surface by its submitted id for display', () => {
    const invalid = structuredClone(source) as any;
    invalid.surfaces['example.unknown'] = {
      schemaVersion: 1,
      values: {}
    };

    const result = validateStructuredContent(invalid, [surface], {
      contentTypeId: 'page',
      pageKind: 'feature-overview'
    });

    expect(
      result.issues.find((issue) => issue.code === 'unknown_surface')
    ).toMatchObject({ params: { label: 'example.unknown' } });
  });

  it('projects only role-readable fields and nested values', () => {
    const publicPayload = projectStructuredContent(
      source,
      [surface],
      'public'
    )!;
    const editorPayload = projectStructuredContent(
      source,
      [surface],
      'editor'
    )!;
    const publicValues = publicPayload.surfaces['example.feature-cards']
      .values as any;
    const editorValues = editorPayload.surfaces['example.feature-cards']
      .values as any;

    expect(publicValues.heading).toBe('Capabilities');
    expect(publicValues.layout).toBe('grid');
    expect(publicValues.cards[0].weight).toBeUndefined();
    expect(editorValues.cards[0].weight).toBe(1);
  });

  it('enforces nested field permissions and rejects undeclared values', () => {
    const changed = structuredClone(source);
    const values = changed.surfaces['example.feature-cards'].values as any;
    values.cards[0].weight = 7;
    values.unregistered = 'not declared';

    const result = validateStructuredContent(changed, [surface], {
      contentTypeId: 'page',
      pageKind: 'feature-overview',
      actorRole: 'editor',
      current: source
    });

    expect(result.valid).toBe(false);
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'field_not_editable',
          path: 'example.feature-cards.cards[local].weight'
        }),
        expect.objectContaining({
          code: 'unknown_field',
          path: 'structuredContent.surfaces.example.feature-cards.values.unregistered'
        })
      ])
    );
  });

  it('clones translatable data without persisting code-owned values', () => {
    const withCodeOwned = structuredClone(source) as any;
    const values = withCodeOwned.surfaces['example.feature-cards'].values;
    values['tracking-key'] = 'implementation-value';
    values.cards[0]['internal-key'] = 'card-local';

    const cloned = cloneStructuredContentForTranslation(withCodeOwned, [
      surface
    ])!;
    const clonedValues = cloned.surfaces['example.feature-cards'].values as any;

    expect(clonedValues['tracking-key']).toBeUndefined();
    expect(clonedValues.cards[0]['internal-key']).toBeUndefined();
    expect(clonedValues.layout).toBe('grid');
  });

  it('rejects ambiguous paths and editable code-owned fields', () => {
    expect(() =>
      validateEditableSurfaceDefinition({
        ...surface,
        fields: [
          surface.fields[0],
          { ...surface.fields[0], path: 'heading.short' }
        ]
      })
    ).toThrow(/overlap|ambiguous/i);

    expect(() =>
      validateEditableSurfaceDefinition({
        ...surface,
        fields: [
          {
            ...surface.fields[0],
            localization: 'code-owned',
            permissions: {
              read: 'public',
              write: 'editor'
            }
          }
        ]
      })
    ).toThrow(/code-owned/);
  });

  it('rejects invalid runtime permission and field metadata', () => {
    expect(() =>
      validateEditableSurfaceDefinition({
        ...surface,
        fields: [
          {
            ...surface.fields[0],
            permissions: {
              read: 'admin',
              write: 'editor'
            }
          }
        ]
      } as EditableSurfaceDefinition)
    ).toThrow(/read\/write permissions/);

    expect(() =>
      validateEditableSurfaceDefinition({
        ...surface,
        fields: [
          {
            ...surface.fields[0],
            kind: 'unsupported'
          }
        ]
      } as unknown as EditableSurfaceDefinition)
    ).toThrow(/field kind/);

    expect(() =>
      validateEditableSurfaceDefinition({
        ...surface,
        fields: [
          {
            ...surface.fields[4],
            fields: [
              {
                ...surface.fields[4].fields[0],
                path: 'id'
              }
            ]
          }
        ]
      })
    ).toThrow(/reserves "id"/);
  });
});
