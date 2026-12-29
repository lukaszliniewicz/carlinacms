<script lang="ts">
  import type {
    BookingAdminReservationPage,
    BookingAdminReservationActionData
  } from '../admin-reservation-types';
  import { reservationsAdminText } from './reservations-admin.text';
  import type { InterfaceTextKey } from '@carlinacms/sveltekit/i18n/interface-text';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  const {
    data,
    form
  }: {
    data: BookingAdminReservationPage;
    form?: BookingAdminReservationActionData | null;
  } = $props();
  const reservationId = $derived(data.selected?.id ?? '');
  const refunds = $derived(
    (data.unconfirmedRefunds ?? []).filter(
      (refund) => refund.reservationId === reservationId
    )
  );
  const outcome = $derived(
    form?.refundSettlement?.reservationId === reservationId
      ? form.refundSettlement
      : undefined
  );
  const t = useInterfaceText(reservationsAdminText);
  const format = useInterfaceFormat();
  type TextKey = InterfaceTextKey<typeof reservationsAdminText>;
  const purposeKeys = {
    cancellation: 'refundHoldsDates',
    'price-adjustment': 'refundHoldsCancellation',
    other: 'refundHoldsMoney'
  } as const satisfies Record<string, TextKey>;
  const stateKeys = {
    settled: 'refundSettled',
    paid: 'refundPaid',
    pending: 'refundPending',
    failed: 'refundFailed'
  } as const satisfies Record<string, TextKey>;
  const errorKeys = {
    'too-early': 'refundErrorTooEarly',
    'already-settled': 'refundErrorSettled',
    refused: 'refundErrorRefused',
    interrupted: 'refundErrorInterrupted',
    unavailable: 'refundErrorUnavailable'
  } as const satisfies Record<string, TextKey>;
  function money(amount: number, currency: string) {
    const { maximumFractionDigits: digits = 2 } = new Intl.NumberFormat('en', {
      style: 'currency',
      currency
    }).resolvedOptions();
    return format.number(amount / 10 ** digits, {
      style: 'currency',
      currency
    });
  }
  const action = (name: string) =>
    `?/${name}&reservationId=${encodeURIComponent(reservationId)}#unconfirmed-refunds`;
</script>

{#snippet target(refundId: string, requestId: string)}
  <input type="hidden" name="reservationId" value={reservationId} />
  <input type="hidden" name="refundId" value={refundId} />
  <input type="hidden" name="requestId" value={requestId} />
{/snippet}

{#snippet check(refundId: string)}
  <form method="POST" action={action('checkRefund')}>
    {@render target(refundId, data.mutationRequestId)}
    <button type="submit">{t('refundCheck')}</button>
  </form>
{/snippet}

{#if refunds.length || outcome}
  <section class="refunds" aria-labelledby="unconfirmed-refunds">
    <h3 id="unconfirmed-refunds">{t('refundTitle')}</h3>
    {#if outcome?.error}
      <p class="error" role="alert">{t(errorKeys[outcome.error])}</p>
      <!-- A refund that has been settled is no longer listed below. -->
      {#if outcome.error === 'interrupted' && !refunds.some(({ refundId }) => refundId === outcome.refundId)}
        {@render check(outcome.refundId)}
      {/if}
    {:else if outcome?.result && outcome.result.state !== 'absent'}
      <p class="status" role="status">
        {t(stateKeys[outcome.result.state], {
          amount: money(outcome.result.amountMinor, outcome.result.currency)
        })}
      </p>
    {/if}
    {#each refunds as refund (refund.refundId)}
      {const absent = $derived(
        outcome?.refundId === refund.refundId &&
          outcome.result?.state === 'absent'
      )}
      <article>
        <p>{t('refundIntro')} {t(purposeKeys[refund.purpose])}</p>
        <dl>
          <div>
            <dt>{t('refundAmount')}</dt>
            <dd>{money(refund.amountMinor, refund.currency)}</dd>
          </div>
          <div>
            <dt>{t('refundSentAt')}</dt>
            <dd>
              <time datetime={refund.sentAt}>
                {format.date(refund.sentAt, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: data.price?.timezone ?? 'UTC'
                })}
              </time>
            </dd>
          </div>
          <div>
            <dt>{t('refundPayment')}</dt>
            <dd class="payment">{refund.paymentReference}</dd>
          </div>
        </dl>
        {#if absent}
          <p role="status">{t('refundAbsent')}</p>
          {#if outcome?.result?.unsentMinor}
            <p>
              {t('refundUnsent', {
                amount: money(outcome.result.unsentMinor, refund.currency)
              })}
            </p>
          {/if}
          <form method="POST" action={action('settleRefund')}>
            {@render target(
              refund.refundId,
              outcome?.requestId ?? data.mutationRequestId
            )}
            <label>
              <input
                type="checkbox"
                name="confirmation"
                value="absent"
                required
              />
              <span>{t('refundAttest')}</span>
            </label>
            <button type="submit">{t('refundSettle')}</button>
          </form>
        {:else}
          {@render check(refund.refundId)}
        {/if}
      </article>
    {/each}
  </section>
{/if}

<style>
  .refunds {
    margin-top: 1.5rem;
    border-top: 1px solid var(--cms-admin-line);
    padding-top: 1.5rem;
  }
  h3,
  p {
    margin: 0;
  }
  h3 {
    scroll-margin-top: 6rem;
    font-size: 1.1rem;
    font-weight: 650;
  }
  p {
    margin-top: 1rem;
    font-size: 0.875rem;
    line-height: 1.6;
  }
  .status {
    font-weight: 600;
  }
  .error {
    padding: 0.75rem 1rem;
    border: 1px solid var(--cms-admin-danger);
    border-radius: var(--cms-admin-radius-small);
  }
  article + article {
    margin-top: 1.5rem;
    border-top: 1px solid var(--cms-admin-line);
    padding-top: 0.5rem;
  }
  dl {
    margin: 1rem 0 0;
  }
  dl > div {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
    justify-content: space-between;
    align-items: baseline;
    padding: 0.4rem 0;
  }
  dt {
    color: var(--cms-admin-muted);
    font-size: 0.875rem;
  }
  dd {
    margin: 0;
    min-width: 0;
  }
  .payment {
    font-family: monospace;
    font-size: 0.8125rem;
    overflow-wrap: anywhere;
    user-select: all;
  }
  form {
    display: grid;
    gap: 1rem;
    justify-items: start;
    margin-top: 1rem;
  }
  label {
    display: flex;
    align-items: start;
    gap: 0.6rem;
    font-size: 0.875rem;
    line-height: 1.6;
  }
  input[type='checkbox'] {
    flex: none;
    margin: 0.25rem 0 0;
    width: 1.1rem;
    height: 1.1rem;
  }
  button {
    padding: 0.7rem 1rem;
    font: inherit;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
    color: var(--cms-admin-ink);
    background: var(--cms-admin-panel);
    border: 1px solid var(--cms-admin-line);
    border-radius: var(--cms-admin-radius-small);
  }
  :is(button, input):focus-visible {
    outline: 3px solid var(--cms-admin-focus);
    outline-offset: 3px;
  }
</style>
