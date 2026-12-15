<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
</script>

<main id="main-content" class="error-page">
  <section class="error-card">
    <p class="eyebrow">{page.status}</p>
    <h1>That page is off course.</h1>
    <p>{page.error?.message ?? 'The requested page could not be found.'}</p>
    <a class="hero-cta" href={resolve('/en')}
      >Return to Northstar <span aria-hidden="true">→</span></a
    >
  </section>
</main>
