<script lang="ts">
  import '../../app.css';
  import { setContentRendererMessages } from '@carlinacms/sveltekit/content/content-renderer-labels';
  import type { LayoutData } from './$types';
  import type { Snippet } from 'svelte';

  const { data, children }: { data: LayoutData; children: Snippet } = $props();

  // Media viewers, code blocks and diagrams in the page body speak the
  // page's language.
  setContentRendererMessages(() => data.messages);
</script>

{@render children()}
