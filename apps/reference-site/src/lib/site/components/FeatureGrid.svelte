<script lang="ts">
  import EditableCollection from '@carlinacms/sveltekit/components/editable/EditableCollection.svelte';
  import EditableSurface from '@carlinacms/sveltekit/components/editable/EditableSurface.svelte';
  import EditableText from '@carlinacms/sveltekit/components/editable/EditableText.svelte';
  import {
    northstarFeatureSurfaceId,
    type NorthstarFeature
  } from '../features';

  const {
    items,
    label
  }: {
    items: readonly NorthstarFeature[];
    label: string;
  } = $props();
</script>

<EditableSurface id={northstarFeatureSurfaceId}>
  <section class="feature-wrap" aria-label={label}>
    <div class="feature-grid">
      <EditableCollection field="cards" {items}>
        {#snippet item(card, _index, controls)}
          <article class="feature-card">
            {@render controls?.()}
            <span class="feature-number"
              ><EditableText field="number" value={card.number} /></span
            >
            <h2><EditableText field="title" value={card.title} /></h2>
            <p><EditableText field="description" value={card.description} /></p>
          </article>
        {/snippet}
      </EditableCollection>
    </div>
  </section>
</EditableSurface>
