<script lang="ts">
  import { editableAddress, editableEditor, editableScope } from './context';

  /**
   * Places a collection's add control, for a list whose end is not where an
   * editor would look for it, such as a horizontal slider. Without one, the
   * control follows the last item. Public pages get nothing.
   */
  const {
    field,
    surface
  }: {
    /** The collection surface field path, as given to `EditableCollection`. */
    field: string;
    surface?: string;
  } = $props();

  const editor = editableEditor();
  const scope = editableScope();
  const address = $derived(
    editor ? editableAddress(field, surface, scope) : undefined
  );
</script>

{#if editor && address}<editor.controls.collectionAdd {address} />{/if}
