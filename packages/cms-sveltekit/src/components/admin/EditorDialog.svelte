<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import { X } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { editorDialogText } from './editor-dialog.text';

  const t = useInterfaceText(editorDialogText);
  const format = useInterfaceFormat();

  const {
    eyebrow,
    title,
    description,
    size = 'wide',
    closeLabel,
    closeDisabled = false,
    onclose,
    children,
    footer
  }: {
    eyebrow?: string;
    title: string;
    description?: string;
    size?: 'medium' | 'wide';
    closeLabel?: string;
    closeDisabled?: boolean;
    onclose: () => void;
    children: Snippet;
    footer?: Snippet;
  } = $props();

  let dialog = $state<HTMLDialogElement>();
  let opener: HTMLElement | null = null;
  let destroying = false;

  const restoreFocus = () => {
    const target = opener;
    queueMicrotask(() => {
      if (target?.isConnected) target.focus();
    });
  };
  const showModal = (node: HTMLDialogElement) => {
    opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (!node.open) node.showModal();
    return {
      destroy: () => {
        destroying = true;
        if (node.open) node.close();
        restoreFocus();
      }
    };
  };
  const requestClose = () => {
    if (!closeDisabled && dialog?.open) dialog.close();
  };
  const closed = () => {
    if (destroying) return;
    onclose();
    restoreFocus();
  };
</script>

<dialog
  bind:this={dialog}
  lang={format.language}
  {@attach fromAction(showModal)}
  class={[
    'editor-dialog',
    {
      'editor-dialog-medium': size === 'medium',
      'editor-dialog-wide': size === 'wide'
    }
  ]}
  aria-label={title}
  oncancel={(event) => {
    if (closeDisabled) event.preventDefault();
  }}
  onclose={closed}
  onclick={(event) => {
    if (event.target === event.currentTarget) requestClose();
  }}
>
  <div class="editor-dialog-card">
    <header class="editor-dialog-header">
      <div>
        {#if eyebrow}
          <p class="eyebrow">{eyebrow}</p>
        {/if}
        <h2>{title}</h2>
        {#if description}
          <p>{description}</p>
        {/if}
      </div>
      <button
        class="editor-dialog-close"
        type="button"
        aria-label={closeLabel ?? t('closeDialog')}
        disabled={closeDisabled}
        onclick={requestClose}
      >
        <X aria-hidden="true" />
      </button>
    </header>
    <div class="editor-dialog-body">
      {@render children()}
    </div>
    {#if footer}
      <footer class="editor-dialog-footer">
        {@render footer()}
      </footer>
    {/if}
  </div>
</dialog>
