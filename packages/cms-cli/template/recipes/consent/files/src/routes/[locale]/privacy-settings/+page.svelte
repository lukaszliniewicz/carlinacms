<script lang="ts">
  import ConsentPreferenceWidget from '@carlinacms/module-consent/components/ConsentPreferenceWidget.svelte';

  const { data } = $props();

  const message = (key: string) => data.messages?.[key] ?? key;
</script>

<svelte:head>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<main id="main-content" class="consent-preferences-page">
  {#if data.saved}
    <p role="status">{message(data.messageKeys.saved)}</p>
  {/if}

  {#if data.necessaryOnly}
    <section aria-labelledby="consent-preferences-title">
      <h1 id="consent-preferences-title">{message(data.messageKeys.title)}</h1>
      <p>{message(data.messageKeys.necessaryOnlyConfigured)}</p>
    </section>
  {:else if 'catalogue' in data && 'form' in data && 'links' in data}
    <ConsentPreferenceWidget
      catalogue={data.catalogue}
      form={data.form}
      links={data.links}
      {message}
      messageKeys={data.messageKeys}
    />
  {/if}
</main>
