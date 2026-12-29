<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/paths';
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
  const selected = $derived(data.selected);
  const cancellation = $derived(data.cancellation);
  const progress = $derived(cancellation?.progress);
  const preview = $derived(
    form?.cancellationPreview?.reservationId === selected?.id &&
      form?.cancellationPreview?.expectedVersion === selected?.version
      ? form?.cancellationPreview
      : undefined
  );
  const t = useInterfaceText(reservationsAdminText);
  const format = useInterfaceFormat();
  type ReservationsAdminTextKey = InterfaceTextKey<
    typeof reservationsAdminText
  >;
  const progressStateKeys = {
    requested: 'cancellationRequested',
    'collection-stopped': 'cancellationCollectionStopped',
    completed: 'cancellationCompleted'
  } as const satisfies Record<string, ReservationsAdminTextKey>;
  const deliveryKeys = {
    queued: 'cancellationQueued',
    processing: 'cancellationProcessing',
    retrying: 'cancellationRetrying',
    'refund-pending': 'cancellationRefundPending',
    attention: 'cancellationAttention'
  } as const satisfies Record<string, ReservationsAdminTextKey>;
  function deliveryText(delivery: string) {
    const key = deliveryKeys[delivery as keyof typeof deliveryKeys];
    return key ? t(key) : delivery;
  }
  const money = (
    amount: number,
    currency = preview?.currency ?? data.price?.currency ?? 'EUR'
  ) => {
    const { maximumFractionDigits: digits = 2 } = new Intl.NumberFormat('en', {
      style: 'currency',
      currency
    }).resolvedOptions();
    return format.number(amount / 10 ** digits, {
      style: 'currency',
      currency
    });
  };
  const instant = (date: string) =>
    format.date(date, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: data.price?.timezone ?? 'UTC'
    });
</script>

{#if selected && cancellation && (cancellation.error || progress || (cancellation.available && selected.state === 'confirmed'))}
  <section class="cancellation" aria-labelledby="cancellation-title">
    <h3 id="cancellation-title">{t('cancellationTitle')}</h3>
    {#if cancellation.error}
      <p role="alert">{t('cancellationStatusError')}</p>
    {:else if progress}
      <p class="status" role="status">{t(progressStateKeys[progress.state])}</p>
      {#if progress.failedRefund}<p>
          {t('cancellationRefundFailed', {
            amount: money(
              progress.failedRefund.amountMinor,
              progress.failedRefund.currency
            )
          })}
          {#if progress.state !== 'completed'}
            {t('cancellationRefundFailedReserved')}
          {/if}
        </p>{:else if progress.delivery !== 'completed'}<p>
          {deliveryText(progress.delivery)}
        </p>{/if}
      <p class="timestamp">
        {instant(progress.completedAt ?? progress.requestedAt)}
      </p>
    {:else if preview}
      <dl>
        <div>
          <dt>
            {t(
              preview.refundBasisPoints === null
                ? 'cancellationRetention'
                : 'cancellationRate'
            )}
          </dt>
          <dd>
            {#if preview.refundBasisPoints === null}{money(
                preview.retainedMinor ?? 0
              )}{:else}{format.number(preview.refundBasisPoints / 10000, {
                style: 'percent',
                maximumFractionDigits: 2
              })}{/if}
          </dd>
        </div>
        <div>
          <dt>{t('cancellationPaid')}</dt>
          <dd>{money(preview.settledMinor)}</dd>
        </div>
        <div>
          <dt>{t('cancellationRefunded')}</dt>
          <dd>{money(preview.refundedMinor)}</dd>
        </div>
        {#if preview.failedPriceRefundMinor > 0}
          <div>
            <dt>{t('cancellationPriceRefundFailed')}</dt>
            <dd>{money(preview.failedPriceRefundMinor)}</dd>
          </div>
        {/if}
        <div>
          <dt>{t('cancellationEstimate')}</dt>
          <dd>
            {preview.additionalRefundMinor === null
              ? t('cancellationUnknown')
              : money(preview.additionalRefundMinor)}
          </dd>
        </div>
      </dl>
      <p class="timestamp">
        {t('cancellationReviewedAt')}: {instant(preview.evaluatedAt)}
      </p>
      {#if preview.resolution?.mode === 'return-all'}<p>
          {t('cancellationReason')}: {t(
            preview.resolution.reason === 'mutual-agreement'
              ? 'cancellationMutual'
              : preview.resolution.reason === 'neither-party-responsible'
                ? 'cancellationNoFault'
                : 'cancellationOperatorFault'
          )}
        </p>
        {#if preview.resolution.reason === 'operator-non-performance'}<p>
            {t('cancellationCompensation')}
          </p>{/if}
      {/if}
      <p>{t('cancellationEstimateHint')}</p>
      <p>{t('cancellationIrreversible')}</p>
      <form
        method="POST"
        action={`?/cancelReservation&reservationId=${encodeURIComponent(selected.id)}#cancellation-title`}
      >
        <input type="hidden" name="reservationId" value={selected.id} />
        <input
          type="hidden"
          name="expectedVersion"
          value={preview.expectedVersion}
        />
        <input type="hidden" name="requestId" value={preview.requestId} />
        {#if preview.refundBasisPoints === null}
          <input
            type="hidden"
            name="retainedMinor"
            value={preview.retainedMinor}
          />
          <input
            type="hidden"
            name="resolutionReason"
            value={preview.resolution?.mode === 'return-all'
              ? preview.resolution.reason
              : 'policy'}
          />
          <input
            type="hidden"
            name="evidenceReference"
            value={preview.resolution?.mode === 'return-all'
              ? preview.resolution.evidenceReference
              : ''}
          />
        {:else}<input
            type="hidden"
            name="refundBasisPoints"
            value={preview.refundBasisPoints}
          />{/if}
        <label>
          <input type="checkbox" name="confirmation" value="cancel" required />
          <span>{t('cancellationAttest')}</span>
        </label>
        <button type="submit">{t('cancellationConfirm')}</button>
      </form>
    {:else}
      <form
        method="POST"
        action={`?/previewCancellation&reservationId=${encodeURIComponent(selected.id)}#cancellation-title`}
      >
        <input type="hidden" name="reservationId" value={selected.id} />
        <input type="hidden" name="expectedVersion" value={selected.version} />
        <input type="hidden" name="requestId" value={data.mutationRequestId} />
        <label>
          {t('cancellationReason')}
          <select name="resolutionReason">
            <option value="policy">{t('cancellationPolicyReason')}</option>
            <option value="mutual-agreement">{t('cancellationMutual')}</option>
            <option value="neither-party-responsible">
              {t('cancellationNoFault')}
            </option>
            <option value="operator-non-performance">
              {t('cancellationOperatorFault')}
            </option>
          </select>
        </label>
        <label>
          {t('cancellationEvidence')}<input
            name="evidenceReference"
            minlength="4"
            maxlength="120"
            pattern="[A-Za-z0-9][A-Za-z0-9._:-]*"
          />
        </label>
        <p>{t('cancellationEvidenceHint')}</p>
        <button type="submit">{t('cancellationPreview')}</button>
      </form>
    {/if}
    {#if cancellation.error || progress}
      <a
        href={cmsPath(
          `/admin/booking/reservations?reservationId=${encodeURIComponent(selected.id)}#reservation-detail`
        )}
      >
        {t('cancellationRefresh')}
      </a>
    {/if}
  </section>
{/if}

<style>
  .cancellation {
    margin-top: 1.5rem;
    border-top: 1px solid var(--cms-admin-line, #d8dee8);
    padding-top: 1.25rem;
  }
  select,
  input:not([type='hidden']):not([type='checkbox']) {
    width: 100%;
    min-height: 2.75rem;
    padding: 0.6rem;
    border: 1px solid var(--cms-admin-line);
    border-radius: 0.4rem;
    background: var(--cms-admin-panel);
    color: var(--cms-admin-text);
  }
  h3 {
    margin: 0 0 1rem;
    font-size: 1.1rem;
  }
  p {
    line-height: 1.55;
  }
  .status {
    font-weight: 650;
  }
  .timestamp {
    font-size: 0.875rem;
    color: var(--cms-admin-muted, #64748b);
  }
  dl {
    margin: 0;
  }
  dl > div {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--cms-admin-line, #d8dee8);
  }
  dt {
    color: var(--cms-admin-muted, #64748b);
  }
  dd {
    margin: 0;
    text-align: right;
    font-weight: 600;
  }
  form {
    display: grid;
    gap: 1rem;
    justify-items: start;
  }
  label {
    display: flex;
    align-items: flex-start;
    gap: 0.6rem;
    line-height: 1.5;
  }
  input[type='checkbox'] {
    flex-shrink: 0;
    margin-top: 0.3rem;
    width: 1rem;
    height: 1rem;
  }
  button {
    border: 1px solid var(--cms-admin-line, #d8dee8);
    background: var(--cms-admin-panel, #fff);
    color: var(--cms-admin-ink, #172033);
    border-radius: 0.5rem;
    padding: 0.7rem 1rem;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    text-align: left;
  }
  button:hover {
    background: var(--cms-admin-bg, #f1f5f9);
  }
  button:focus-visible,
  a:focus-visible {
    outline: 2px solid var(--cms-admin-primary, #2563eb);
    outline-offset: 3px;
  }
  a {
    display: inline-block;
    margin-top: 0.75rem;
    color: var(--cms-admin-primary, #2563eb);
  }
  @media (max-width: 420px) {
    dl > div {
      display: block;
    }
    dd {
      text-align: left;
      margin-top: 0.2rem;
    }
    button {
      width: 100%;
    }
  }
</style>
