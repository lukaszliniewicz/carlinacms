<script lang="ts">
  const { data } = $props();
</script>

<svelte:head>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<main id="main-content" class="consent-document-page">
  <article aria-labelledby="consent-document-title">
    <p class="consent-document-version">
      {data.document.documentCode} · {data.document.versionLabel}
    </p>
    <h1 id="consent-document-title">{data.document.title}</h1>
    <div class="consent-document-body rendered-content">
      <!-- eslint-disable-next-line svelte/no-at-html-tags -- The composed catalogue writer sanitizes canonical HTML before hashing and publication. -->
      {@html data.document.bodyHtml}
    </div>
  </article>
</main>
