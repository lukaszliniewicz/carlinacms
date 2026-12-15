<script lang="ts">
  import { editableAddress, editableEditor, editableScope } from './context';

  /**
   * Plain text, edited in the site's own element. Place it inside the element
   * that styles the text: `<h1><EditableText field="heading" value={…} /></h1>`.
   * Public pages get the text node and nothing else.
   */
  const {
    field,
    surface,
    page = false,
    value,
    placeholder
  }: {
    /** A page field (`heading`, `introduction`) or a surface field path. */
    field: string;
    surface?: string;
    /** Names a page field inside an `EditableSurface`. */
    page?: boolean;
    /** The public value. In edit mode the draft's value is shown instead. */
    value?: string | null;
    /** Shown while an editor has emptied the field. */
    placeholder?: string;
  } = $props();

  const editor = editableEditor();
  const scope = editableScope();
  const address = $derived(
    editor ? editableAddress(field, surface, scope, page) : undefined
  );
</script>

{#if editor && address}<editor.controls.text
    {address}
    value={value ?? ''}
    {placeholder}
  />{:else}{value ?? ''}{/if}
