<script lang="ts">
  import type { Snippet } from 'svelte';
  import { editableAddress, editableEditor, editableScope } from './context';

  /**
   * Content an editor may hide. Publicly it renders only when `visible`; in
   * edit mode hidden content stays on screen, marked, with a toggle.
   */
  const {
    field,
    surface,
    visible = true,
    children
  }: {
    /** A surface field path whose visibility editors may change. */
    field: string;
    surface?: string;
    visible?: boolean;
    children: Snippet;
  } = $props();

  const editor = editableEditor();
  const scope = editableScope();
  const address = $derived(
    editor ? editableAddress(field, surface, scope) : undefined
  );
</script>

{#if editor && address}<editor.controls.visible
    {address}
    {visible}
    {children}
  />{:else if visible}{@render children()}{/if}
