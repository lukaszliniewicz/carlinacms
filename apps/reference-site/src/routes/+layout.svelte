<script lang="ts">
  import { page } from '$app/state';

  const { children } = $props();
  // Public pages carry their language's messages; the admin and the root
  // redirect fall back to English.
  const skipLabel = $derived(
    (page.data.messages as { skipToContent?: string } | undefined)
      ?.skipToContent ?? 'Skip to content'
  );
</script>

<a class="skip-link" href="#main-content">{skipLabel}</a>
{@render children()}

<style>
  .skip-link {
    position: fixed;
    z-index: 100;
    top: 0.75rem;
    left: 0.75rem;
    padding: 0.65rem 0.9rem;
    color: var(--cms-color-primary-contrast, Canvas);
    background: var(--cms-color-primary, CanvasText);
    font-family: var(--cms-typography-body-font, system-ui, sans-serif);
    transform: translateY(-160%);
  }

  .skip-link:focus {
    transform: translateY(0);
  }
</style>
