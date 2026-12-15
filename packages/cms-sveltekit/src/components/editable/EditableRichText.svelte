<script lang="ts">
  import type { Snippet } from 'svelte';
  import ContentRenderer from '../ContentRenderer.svelte';
  import { editableAddress, editableEditor, editableScope } from './context';

  /**
   * Formatted text: the page body or a rich-text surface field. Public pages
   * render it with `ContentRenderer`, or with the site's own snippet.
   */
  const {
    field,
    surface,
    page = false,
    value,
    placeholder,
    children
  }: {
    /** `body`, or a rich-text surface field path. */
    field: string;
    surface?: string;
    /** Names a page field inside an `EditableSurface`. */
    page?: boolean;
    /** The public, sanitized HTML. */
    value?: string | null;
    /** Shown while the field is empty in edit mode. */
    placeholder?: string;
    /** Renders the HTML instead of `ContentRenderer`. */
    children?: Snippet<[string]>;
  } = $props();

  const editor = editableEditor();
  const scope = editableScope();
  const address = $derived(
    editor ? editableAddress(field, surface, scope, page) : undefined
  );
</script>

{#if editor && address}<editor.controls.richText
    {address}
    value={value ?? ''}
    {placeholder}
    {children}
  />{:else if children}{@render children(value ?? '')}{:else}<ContentRenderer
    html={value ?? ''}
  />{/if}
