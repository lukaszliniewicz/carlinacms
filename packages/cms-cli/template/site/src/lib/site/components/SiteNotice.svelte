<script lang="ts">
  import type { Snippet } from 'svelte';

  // A page outside any language: the chooser at / and the static 404.
  const { siteName, children }: { siteName: string; children: Snippet } =
    $props();
</script>

<main id="main-content" class="site-notice">
  <p class="wordmark">
    <img src="/mark.svg" alt="" width="48" height="48" />
    <span>{siteName}</span>
  </p>
  {@render children()}
</main>

<style>
  .site-notice {
    display: grid;
    align-content: center;
    gap: clamp(2.5rem, 6vw, 4rem);
    width: min(36rem, calc(100% - 2rem));
    min-height: 100vh;
    margin: 0 auto;
    padding-block: 3rem;
  }

  .site-notice .wordmark {
    margin: 0;
  }

  .site-notice :global(h1) {
    margin: 0;
  }
</style>
