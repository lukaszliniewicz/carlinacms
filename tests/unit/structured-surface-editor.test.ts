import { describe, expect, it } from 'vitest';
import {
  addStructuredCollectionItem,
  moveStructuredCollectionItem,
  removeStructuredCollectionItem,
  updateStructuredEditorValue
} from '@carlinacms/sveltekit/editor/structured-surfaces';
import { listLocalizedEditableFieldInstances } from '@carlinacms/core/editable-field-paths';
import { validateStructuredContent } from '@carlinacms/core/editable-surfaces';
import { northstarSiteModule } from '../../apps/reference-site/src/lib/site/module';
import { featureStructuredContent } from '../../apps/reference-site/src/lib/site/features';
import {
  editableSurfaceContract,
  mergeEditableSurfaceContent
} from '@carlinacms/sveltekit/server/operations/editable-surface-operations';
import {
  updateEditableSurfaceInputSchema,
  validateEditableSurfaceInputSchema
} from '@carlinacms/sveltekit/server/api/contracts';

const surface = northstarSiteModule.editableSurfaces[0];
const cards = surface.fields.find((field) => field.kind === 'collection')!;

describe('structured-surface editor primitives', () => {
  it('explains only declared structural controls to UI and agents', () => {
    const contract = editableSurfaceContract(surface, 'editor');

    expect(contract.structuralLimits).toEqual([
      {
        path: 'cards',
        countEditable: false,
        orderEditable: true,
        minimumItems: 3,
        maximumItems: 3,
        stableItemIdsRequired: true
      }
    ]);
    expect(
      contract.fields.find((field) => field.path === 'cards')
    ).toMatchObject({
      value: true,
      order: true,
      count: false
    });
  });

  it('uses the same strict payload shape for validation and update adapters', () => {
    const base = {
      pageId: 'page-id',
      surfaceId: surface.id,
      lockVersion: 3,
      content: featureStructuredContent('en').surfaces[surface.id]
    };

    expect(validateEditableSurfaceInputSchema.safeParse(base).success).toBe(
      true
    );
    expect(
      updateEditableSurfaceInputSchema.safeParse({
        ...base,
        idempotencyKey: 'surface-update-1'
      }).success
    ).toBe(true);
    expect(
      validateEditableSurfaceInputSchema.safeParse({
        ...base,
        unsupported: true
      }).success
    ).toBe(false);
  });

  it('addresses collection fields by stable ID across reorder', () => {
    const initial = featureStructuredContent('en');
    const before = listLocalizedEditableFieldInstances([surface], initial).map(
      (instance) => instance.path
    );
    const moved = moveStructuredCollectionItem(
      initial,
      surface,
      cards,
      'decisions',
      1
    );
    const after = listLocalizedEditableFieldInstances([surface], moved).map(
      (instance) => instance.path
    );

    expect(new Set(after)).toEqual(new Set(before));
    expect(
      (
        moved.surfaces[surface.id].values.cards as Array<{
          id: string;
        }>
      ).map((item) => item.id)
    ).toEqual(['rhythm', 'decisions', 'handoffs']);
  });

  it('honours declared fixed collection count', () => {
    const initial = featureStructuredContent('en');

    expect(
      addStructuredCollectionItem(initial, surface, cards, 'extra')
    ).toEqual(initial);
    expect(
      removeStructuredCollectionItem(initial, surface, cards, 'decisions')
    ).toEqual(initial);
  });

  it('updates a scalar collection field without replacing the layout', () => {
    const initial = featureStructuredContent('en');
    const title = cards.fields.find((field) => field.path === 'title')!;
    const next = updateStructuredEditorValue(
      initial,
      surface,
      title,
      'Revised title',
      { collection: cards, itemId: 'decisions' }
    );
    const validation = validateStructuredContent(next, [surface], {
      contentTypeId: 'page',
      pageKind: 'feature-overview',
      mode: 'draft',
      actorRole: 'editor',
      current: initial
    });

    expect(validation.valid).toBe(true);
    expect(
      (
        next.surfaces[surface.id].values.cards as Array<{
          id: string;
          title: string;
        }>
      )[0].title
    ).toBe('Revised title');

    const agentPayload = mergeEditableSurfaceContent(
      initial,
      surface,
      next.surfaces[surface.id]
    );
    expect(agentPayload).toEqual(next);
    expect(
      validateStructuredContent(agentPayload, [surface], {
        contentTypeId: 'page',
        pageKind: 'feature-overview',
        mode: 'draft',
        actorRole: 'editor',
        current: initial
      })
    ).toEqual(validation);
  });
});
