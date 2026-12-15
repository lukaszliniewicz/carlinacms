<script lang="ts">
  import type { Snippet } from 'svelte';
  import { editableScope, provideEditableScope } from './context';

  /** Names the surface for the primitives inside it. Renders no markup. */
  const { id, children }: { id: string; children: Snippet } = $props();

  const outer = editableScope();
  provideEditableScope({
    get surface() {
      return id;
    },
    get item() {
      return outer.surface === id ? outer.item : undefined;
    }
  });
</script>

{@render children()}
