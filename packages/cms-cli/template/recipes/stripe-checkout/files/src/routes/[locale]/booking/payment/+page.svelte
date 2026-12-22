<script lang="ts">
  import AltchaWidget from '@carlinacms/integration-altcha/components/AltchaWidget.svelte';
  import type { PageData } from './$types';
  const { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>{data.paymentPresentation.title}</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<main id="main-content" class="payment-interstitial">
  <h1>{data.paymentPresentation.title}</h1>
  <p>{data.paymentPresentation.body}</p>
  {#if data.action && data.csrfToken && data.idempotencyKey}
    <form method="POST" action={data.action}>
      <input
        type="hidden"
        name={data.transportFields.csrf}
        value={data.csrfToken}
      />
      <input
        type="hidden"
        name={data.transportFields.idempotencyKey}
        value={data.idempotencyKey}
      />
      <div class="payment-form-trap" aria-hidden="true" inert>
        <label for="booking-payment-company">Company</label>
        <input
          id="booking-payment-company"
          name={data.transportFields.honeypot}
          type="text"
          tabindex="-1"
          autocomplete="off"
          value=""
        />
      </div>
      <AltchaWidget
        challengeUrl={data.abuseChallengeUrl}
        responseField={data.transportFields.abuseProof}
        fallbackHref={data.abuseFallbackHref}
        fallbackLabel={data.locale === 'pl'
          ? 'Skorzystaj z formularza alternatywnego'
          : 'Use the alternative form'}
        language={data.locale}
        unavailableMessage={data.locale === 'pl'
          ? 'Nie udało się uruchomić zabezpieczenia formularza.'
          : 'The form security check could not be loaded.'}
      />
      <button type="submit">
        {data.locale === 'pl' ? 'Przejdź do płatności' : 'Continue to payment'}
      </button>
    </form>
  {/if}
</main>

<style>
  .payment-interstitial {
    max-width: 42rem;
    margin: 0 auto;
    padding: 4rem 1.25rem 6rem;
  }
  h1 {
    margin: 0 0 1rem;
  }
  form {
    margin-top: 2rem;
  }
  .payment-form-trap {
    position: absolute;
    left: -10000px;
    width: 1px;
    height: 1px;
    overflow: hidden;
  }
  button {
    padding: 0.85rem 1.2rem;
    border: 0;
    border-radius: 0.2rem;
    background: var(--cms-color-primary, #315f53);
    color: var(--cms-color-primary-contrast, #fff);
    font: inherit;
    cursor: pointer;
  }
  button:focus-visible {
    outline: 3px solid var(--cms-color-focus, #1677ff);
    outline-offset: 2px;
  }
</style>
