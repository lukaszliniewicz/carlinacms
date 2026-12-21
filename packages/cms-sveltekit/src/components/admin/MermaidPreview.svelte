<script lang="ts">
  import { renderMermaidSvg } from '@carlinacms/sveltekit/diagrams/mermaid';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { richTextText } from './rich-text.text';

  const t = useInterfaceText(richTextText);
  const format = useInterfaceFormat();

  const {
    source,
    title,
    description,
    onvaliditychange
  }: {
    source: string;
    title: string;
    description: string;
    onvaliditychange?: (valid: boolean, message: string) => void;
  } = $props();

  let host = $state<HTMLDivElement>();
  let svg = $state('');
  let message = $state(t('mermaidNeedsInput'));
  let loading = $state(false);
  let renderToken = 0;

  $effect(() => {
    if (!host) return;
    const input = { source, title, description };
    const token = ++renderToken;
    svg = '';
    if (!source.trim() || !title.trim() || !description.trim()) {
      loading = false;
      message = t('mermaidNeedsInput');
      onvaliditychange?.(false, message);
      return;
    }
    loading = true;
    message = t('mermaidRendering');
    onvaliditychange?.(false, message);
    void renderMermaidSvg(input, host).then(
      (result) => {
        if (token !== renderToken) return;
        svg = result.svg;
        loading = false;
        message = t('mermaidValidMessage');
        onvaliditychange?.(true, message);
      },
      (cause: unknown) => {
        if (token !== renderToken) return;
        loading = false;
        message =
          cause instanceof Error ? cause.message : t('mermaidRenderFailed');
        onvaliditychange?.(false, message);
      }
    );
    return () => {
      if (renderToken === token) renderToken += 1;
    };
  });
</script>

<div class="mermaid-editor-preview" bind:this={host} aria-busy={loading}>
  {#if svg}
    <div class="mermaid-editor-preview-svg">
      <!-- eslint-disable-next-line svelte/no-at-html-tags -- SVG comes from the engine strict Mermaid renderer. -->
      {@html svg}
    </div>
  {:else}
    <p
      class={{
        'form-error':
          !loading && source.trim() && title.trim() && description.trim()
      }}
      aria-hidden="true"
    >
      {message}
    </p>
  {/if}
</div>
<p class="form-status" lang={format.language} aria-live="polite">
  {message}
</p>
