<script lang="ts">
  import { RotateCcw, X } from '@lucide/svelte';
  import { tick } from 'svelte';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import type { UndoNotice } from './edit-draft.svelte';
  import { editingText } from './editing.text';

  /**
   * Offers to take back the latest removal. It stays for ten seconds, longer
   * while the pointer or focus is on it, and goes as soon as the draft
   * changes again.
   */
  const {
    notice,
    ondismiss
  }: {
    notice: UndoNotice | null;
    ondismiss: () => void;
  } = $props();

  const t = useInterfaceText(editingText);
  const common = useInterfaceText(commonText);
  const format = useInterfaceFormat();
  const visibleFor = 10_000;
  let element = $state<HTMLElement>();
  let undoButton = $state<HTMLButtonElement>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let held = false;

  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const start = () => {
    stop();
    if (!held) timer = setTimeout(ondismiss, visibleFor);
  };

  $effect(() => {
    if (!notice) return stop;
    held = false;
    start();
    // A removed control takes focus with it: give it somewhere to go.
    if (notice.undo)
      void tick().then(() => {
        if (!document.activeElement || document.activeElement === document.body)
          undoButton?.focus();
      });
    return stop;
  });

  /**
   * Runs an action from the notice. The notice goes with it, so focus that
   * was on it moves to the editing toolbar rather than to the page itself.
   */
  const act = async (action: () => void) => {
    const hadFocus = element?.contains(document.activeElement) ?? false;
    action();
    if (!hadFocus) return;
    await tick();
    if (!document.activeElement || document.activeElement === document.body)
      document
        .querySelector<HTMLElement>(
          '.inline-editor-toolbar :is(button, a[href]):not(:disabled)'
        )
        ?.focus();
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') void act(ondismiss);
  };
  const hold = () => {
    held = true;
    stop();
  };
  const release = (event?: FocusEvent) => {
    if (event && element?.contains(event.relatedTarget as Node | null)) return;
    if (element?.matches(':hover') || element?.contains(document.activeElement))
      return;
    held = false;
    start();
  };
</script>

<!-- The region stays in the page so that what appears in it is announced. -->
<div lang={format.language} role="status" aria-live="polite" aria-atomic="true">
  {#if notice}
    <div
      bind:this={element}
      class="cms-undo-notice"
      data-cms-ui
      role="group"
      aria-label={notice.undo ? common('undo') : t('notice')}
      onpointerenter={hold}
      onpointerleave={() => release()}
      onfocusin={hold}
      onfocusout={release}
    >
      <p>{notice.message}</p>
      {#if notice.undo}<button
          bind:this={undoButton}
          type="button"
          onclick={() => notice.undo && act(notice.undo)}
          onkeydown={escape}
        >
          <RotateCcw aria-hidden="true" />{common('undo')}
        </button>{/if}
      <button
        class="cms-undo-dismiss"
        type="button"
        aria-label={t('dismiss')}
        onclick={() => act(ondismiss)}
        onkeydown={escape}
      >
        <X aria-hidden="true" />
      </button>
    </div>
  {/if}
</div>
