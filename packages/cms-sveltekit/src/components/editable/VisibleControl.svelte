<script lang="ts">
  import { Eye, EyeOff } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import type { EditableAddress } from './context';
  import { useEditDraft } from './edit-draft.svelte';
  import { editingText } from './editing.text';

  const {
    address,
    visible,
    children
  }: {
    address: EditableAddress;
    visible: boolean;
    children: Snippet;
  } = $props();

  const draft = useEditDraft();
  const t = useInterfaceText(editingText);
  const format = useInterfaceFormat();
  const field = $derived.by(() => {
    const resolved = draft.resolve(address);
    return resolved?.kind === 'surface' || resolved?.kind === 'collection'
      ? resolved
      : undefined;
  });
  const shown = $derived(field ? draft.visible(field) : visible);
</script>

{#if field && draft.canToggle(field)}
  <div class={['cms-edit-visible', { 'cms-edit-hidden': !shown }]}>
    <label class="cms-edit-chip" data-cms-ui lang={format.language}>
      <input
        type="checkbox"
        checked={shown}
        onchange={(event) =>
          draft.setVisible(field, event.currentTarget.checked)}
      />{#if shown}<Eye aria-hidden="true" />{t('shown', {
          label: field.label
        })}{:else}<EyeOff aria-hidden="true" />{t('hidden', {
          label: field.label
        })}{/if}
    </label>
    <div class="cms-edit-visible-content" inert={!shown}>
      {@render children()}
    </div>
  </div>
{:else if shown}
  {@render children()}
{/if}
