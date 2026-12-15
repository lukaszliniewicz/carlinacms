<script lang="ts">
  const { children } = $props();
</script>

<a class="skip-link" href="#main-content">Skip to content</a>
{@render children()}

<style>
  .skip-link {
    position: fixed;
    z-index: 100;
    top: 0.75rem;
    left: 0.75rem;
    padding: 0.65rem 0.9rem;
    color: var(--cms-color-primary-contrast, #ffffff);
    background: var(--cms-color-primary, #315f53);
    transform: translateY(-160%);
  }

  .skip-link:focus {
    transform: translateY(0);
  }
</style>
