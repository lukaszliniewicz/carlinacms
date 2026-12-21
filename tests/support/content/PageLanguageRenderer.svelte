<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import ContentRenderer from '@carlinacms/sveltekit/components/ContentRenderer.svelte';
  import { setContentRendererMessages } from '@carlinacms/sveltekit/content/content-renderer-labels';
  import type { LocaleMessages } from '@carlinacms/sveltekit/i18n/messages';

  /** A content body below a locale layout that sets the page's messages. */
  const {
    messages,
    ...renderer
  }: ComponentProps<typeof ContentRenderer> & {
    messages: LocaleMessages;
  } = $props();
  setContentRendererMessages(() => messages);
</script>

<ContentRenderer {...renderer} />
