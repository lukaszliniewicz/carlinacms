<script lang="ts" generics="T extends EditableMediaValue">
  import type { Snippet } from 'svelte';
  import {
    editableAddress,
    editableEditor,
    editableScope,
    type EditableMediaValue
  } from './context';

  /**
   * An image the site renders with its own markup. The snippet receives the
   * value; in edit mode it receives the draft's choice, with `src`, `alt`
   * and the focal point replaced.
   */
  const {
    field,
    surface,
    page = false,
    value,
    children,
    empty
  }: {
    /** `hero`, or a media surface field path. */
    field: string;
    surface?: string;
    /** Names a page field inside an `EditableSurface`. */
    page?: boolean;
    /** The public value; nothing renders without one. */
    value?: T | null;
    /** Receives the value and, in edit mode, the controls to place inside
     * the element that frames it. */
    children: Snippet<[T, Snippet | undefined]>;
    /** Rendered publicly when there is no image. */
    empty?: Snippet;
  } = $props();

  const editor = editableEditor();
  const scope = editableScope();
  const address = $derived(
    editor ? editableAddress(field, surface, scope, page) : undefined
  );
</script>

{#if editor && address}<editor.controls.media
    {address}
    {value}
    {children}
  />{:else if value}{@render children(
    value,
    undefined
  )}{:else}{@render empty?.()}{/if}
