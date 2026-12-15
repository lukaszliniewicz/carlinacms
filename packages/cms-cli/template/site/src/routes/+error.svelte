<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
</script>

<svelte:head>
  <title>{page.status} | __SITE_NAME__</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<main id="main-content" class="auth-page">
  <section class="auth-card">
    <p class="eyebrow">Error {page.status}</p>
    <h1>{page.error?.message ?? 'Something went wrong.'}</h1>
    <p><a href={resolve('/en')}>Return home</a></p>
  </section>
</main>
