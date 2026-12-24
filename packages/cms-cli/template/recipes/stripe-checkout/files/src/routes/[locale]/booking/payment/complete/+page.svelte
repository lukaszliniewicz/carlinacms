<script lang="ts">
  const { data } = $props();
</script>

<svelte:head>
  <title>{data.paymentPresentation.title}</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<main id="main-content" aria-labelledby="payment-status-title">
  <h1 id="payment-status-title">{data.paymentPresentation.title}</h1>
  <p role="status">{data.paymentPresentation.body}</p>
  {#if data.resumeHref}
    <a href={data.resumeHref}>{data.resumeLabel}</a>
  {/if}
</main>

<style>
  main {
    max-width: 42rem;
    margin: 0 auto;
    padding: 4rem 1.25rem;
    color: var(--cms-color-text, #222);
  }
  h1 {
    margin: 0 0 1rem;
    font-size: clamp(2rem, 6vw, 3.5rem);
    line-height: 1.05;
  }
  p {
    font-size: 1.1rem;
    line-height: 1.6;
  }
  a {
    display: inline-block;
    margin-top: 1.5rem;
    color: var(--cms-color-primary, currentColor);
    font-weight: 700;
  }
  a:focus-visible {
    outline: 3px solid var(--cms-color-focus, #1677ff);
    outline-offset: 3px;
  }
</style>
