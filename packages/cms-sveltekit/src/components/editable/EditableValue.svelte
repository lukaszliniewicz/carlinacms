<script lang="ts" generics="T">
  import type { Snippet } from 'svelte';
  import { editableAddress, editableEditor, editableScope } from './context';

  /**
   * A field's current value for markup that depends on it without editing
   * it: a layout class from an enum or from the hero's variant, or a second
   * rendering of a collection, such as a slider's thumbnails. Visitors get
   * `value`. In edit mode the snippet receives the draft's value in the
   * public value's shape, so the page follows changes made through other
   * controls or the "More fields" panel: media keeps the site's sources until
   * an editor chooses another image, the hero's value carries its `variant`,
   * and a collection follows the draft's order, count and item values. A
   * public value of another shape than the field holds is passed on as it
   * is, with a console warning. Renders no markup of its own.
   */
  const {
    field,
    surface,
    page = false,
    value,
    children
  }: {
    /** A page field (`heading`, `introduction`, `body`, `hero`) or a surface
     * field path. */
    field: string;
    surface?: string;
    /** Names a page field inside an `EditableSurface`. */
    page?: boolean;
    /** The public value. */
    value: T;
    children: Snippet<[T]>;
  } = $props();

  const editor = editableEditor();
  const scope = editableScope();
  const address = $derived(
    editor ? editableAddress(field, surface, scope, page) : undefined
  );
</script>

{#if editor && address}<editor.controls.value
    {address}
    {value}
    {children}
  />{:else}{@render children(value)}{/if}
