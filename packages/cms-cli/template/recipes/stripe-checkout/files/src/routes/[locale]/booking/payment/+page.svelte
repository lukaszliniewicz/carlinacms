<script lang="ts">
  import { resolve } from '$app/paths';
  import AltchaWidget from '@carlinacms/integration-altcha/components/AltchaWidget.svelte';
  import { bookingPaymentNotice } from '#lib/site/booking-payment-presentation.ts';
  import type { PageData } from './$types';
  const { data }: { data: PageData } = $props();
  const notice = $derived(
    data.notice
      ? bookingPaymentNotice(data.locale, data.notice, Boolean(data.action))
      : null
  );
  const title = $derived(notice?.title ?? data.paymentPresentation.title);
</script>

<svelte:head>
  <title>{title}</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<main id="main-content" class="payment-interstitial">
  <h1>{title}</h1>
  {#if !notice?.title}
    <p>{data.paymentPresentation.body}</p>
  {/if}
  {#if notice}
    <p class="payment-notice" role="alert">{notice.body}</p>
    {#if data.notice === 'ended'}
      <a href={resolve('/[locale]/booking', { locale: data.locale })}>
        {data.locale === 'pl' ? 'Wróć do rezerwacji' : 'Back to booking'}
      </a>
    {:else if !data.action}
      <a href={resolve('/[locale]/booking/payment', { locale: data.locale })}>
        {data.locale === 'pl' ? 'Sprawdź ponownie' : 'Check again'}
      </a>
    {/if}
  {/if}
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
  .payment-notice {
    margin-top: 1.5rem;
    padding: 0.85rem 1rem;
    border: 1px solid currentColor;
    border-radius: var(--cms-shape-radius-medium, 0.2rem);
    line-height: 1.5;
  }
  a {
    color: inherit;
    font-weight: 700;
  }
  a:focus-visible {
    outline: 3px solid var(--cms-color-focus, #1677ff);
    outline-offset: 3px;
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
    border-radius: var(--cms-shape-radius-medium, 0.2rem);
    background: var(--cms-color-text, CanvasText);
    color: var(--cms-color-background, Canvas);
    font: inherit;
    cursor: pointer;
  }
  button:focus-visible {
    outline: 3px solid var(--cms-color-focus, #1677ff);
    outline-offset: 2px;
  }
</style>
