<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/paths';
  import type {
    BookingAdminReservationPage,
    BookingAdminReservationActionData
  } from '../admin-reservation-types';
  import type { BookingPriceAdjustment } from '../price-adjustment-types';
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
  const price = $derived(data.currentPrice);
  /** The booking keeps its intake when a payment makes a reservation of it. */
  const named = (id: string | null | undefined) =>
    Boolean(id) && (id === price?.reservationId || id === price?.intakeId);
  const target = $derived(
    price?.reservationId
      ? { name: 'reservationId', value: price.reservationId }
      : { name: 'intakeId', value: price?.intakeId ?? '' }
  );
  const query = $derived(
    `${target.name}=${encodeURIComponent(target.value)}#price-changes`
  );
  const preview = $derived.by(() => {
    const result = form?.pricePreview?.result;
    return named(result?.reservationId ?? result?.intakeId)
      ? form?.pricePreview
      : undefined;
  });
  const draft = $derived(
    named(form?.priceDraft?.bookingId) ? form?.priceDraft : undefined
  );
  const t = useInterfaceText(reservationsAdminText);
  const format = useInterfaceFormat();
  type TextKey = InterfaceTextKey<typeof reservationsAdminText>;
  const kindKeys = {
    discount: 'discount',
    charge: 'priceCharge',
    guests: 'priceGuests'
  } as const satisfies Record<BookingPriceAdjustment['kind'], TextKey>;
  const errorKeys = {
    invalid: 'priceErrorInvalid',
    unavailable: 'errorActionUnavailable',
    'adjustment-pending': 'pricePending',
    cancelled: 'priceErrorCancelled',
    expired: 'priceErrorExpired',
    'first-payment': 'priceErrorFirstPayment',
    privacy: 'priceErrorPrivacy',
    'below-zero': 'priceErrorBelowZero',
    'party-not-priced': 'priceErrorParty',
    'no-change': 'priceErrorNoChange',
    'payment-released': 'priceErrorReleased',
    'preview-outdated': 'priceErrorOutdated',
    'request-reused': 'priceErrorOutdated',
    'payment-in-progress': 'priceErrorPaying',
    'payments-refused': 'priceErrorRefused'
  } as const satisfies Record<string, TextKey>;
  function money(amount: number, signed = false) {
    const currency = price?.currency ?? 'EUR';
    const { maximumFractionDigits: digits = 2 } = new Intl.NumberFormat('en', {
      style: 'currency',
      currency
    }).resolvedOptions();
    return format.number(amount / 10 ** digits, {
      style: 'currency',
      currency,
      ...(signed ? { signDisplay: 'exceptZero' as const } : {})
    });
  }
  function label(entry: BookingPriceAdjustment) {
    const kind = t(kindKeys[entry.kind]);
    if (!entry.basisPoints) return kind;
    const share = format.number(entry.basisPoints / 10_000, {
      style: 'percent',
      maximumFractionDigits: 2
    });
    return `${kind} ${share}`;
  }
  function party(value: {
    readonly adults: number;
    readonly children: number;
    readonly pets: number;
  }) {
    return (['adults', 'children', 'pets'] as const)
      .map((key) => `${t(key)}: ${format.number(value[key])}`)
      .join(' · ');
  }
  function refundText(entry: BookingPriceAdjustment) {
    if (entry.refundState === 'paid')
      return t('priceRefundPaid', { amount: money(entry.refundedMinor) });
    const amount = money(entry.refundMinor - entry.refundedMinor);
    return entry.refundState === 'failed'
      ? t('priceRefundFailed', { amount })
      : t('priceRefundPending', { amount });
  }
  const action = (name: string) => `?/${name}&${query}`;
</script>

{#snippet hidden(kind: string)}
  <input type="hidden" name="kind" value={kind} />
  <input type="hidden" name={target.name} value={target.value} />
  <input type="hidden" name="currency" value={price?.currency} />
{/snippet}

{#snippet reasonField(kind: string)}
  <label class="wide">
    {t('priceReason')}
    <input
      name="reason"
      required
      maxlength="500"
      autocomplete="off"
      value={draft?.kind === kind ? (draft.values.reason ?? '') : ''}
    />
  </label>
  <button type="submit">{t('pricePreview')}</button>
{/snippet}

<section class="price-changes" aria-labelledby="price-changes">
  <h3 id="price-changes">{t('priceChanges')}</h3>
  {#if !price}
    <p role="alert">{t('priceReadError')}</p>
  {:else}
    {#if price.adjustments.length}
      <ul>
        {#each price.adjustments as entry (entry.id)}
          <li class={{ rejected: entry.state === 'rejected' }}>
            <div>
              <strong>
                {label(entry)}
              </strong>
              <span class="amount">{money(entry.deltaMinor, true)}</span>
            </div>
            {#if entry.kind === 'guests'}<p>{party(entry)}</p>{/if}
            {#if entry.reason}<p>{entry.reason}</p>{/if}
            <p class="muted">
              <time datetime={entry.createdAt}>
                {format.date(entry.createdAt, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone:
                    (data.price ?? data.selectedAwaiting)?.timezone ?? 'UTC'
                })}
              </time>
            </p>
            {#if entry.state === 'pending'}<p>{t('pricePending')}</p>{/if}
            {#if entry.state === 'rejected'}<p>{t('priceRejected')}</p>
            {:else if entry.refundState !== 'none'}<p>{refundText(entry)}</p>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    <dl>
      <div class="total">
        <dt>{t('priceNow')}</dt>
        <dd>{money(price.totalMinor)}</dd>
      </div>
      {#if price.payments}
        <div>
          <dt>{t('pricePaid')}</dt>
          <dd>{money(price.payments.paidMinor)}</dd>
        </div>
        {#if price.payments.refundedMinor}
          <div>
            <dt>{t('priceRefunded')}</dt>
            <dd>{money(-price.payments.refundedMinor)}</dd>
          </div>
        {/if}
        <div>
          <dt>{t('priceOutstanding')}</dt>
          <dd>{money(price.payments.outstandingMinor)}</dd>
        </div>
      {/if}
    </dl>

    {#if draft}<p class="error" role="alert">
        {t(errorKeys[draft.error])}
      </p>{/if}

    {#if preview}
      {const result = $derived(preview.result)}
      <div class="review">
        <h4>{t('priceReview')}</h4>
        <dl>
          <div>
            <dt>{t(kindKeys[preview.change.kind])}</dt>
            <dd>{money(result.deltaMinor, true)}</dd>
          </div>
          {#if preview.change.kind === 'guests'}<div>
              <dt>{t('priceNewParty')}</dt>
              <dd>{party(result)}</dd>
            </div>{/if}
          <div class="total">
            <dt>{t('priceNew')}</dt>
            <dd>{money(result.totalMinor)}</dd>
          </div>
          {#if result.payments}
            <div>
              <dt>{t('priceNewOutstanding')}</dt>
              <dd>{money(result.payments.outstandingMinor)}</dd>
            </div>
            <div>
              <dt>{t('priceNewRefund')}</dt>
              <dd>{money(result.payments.refundMinor)}</dd>
            </div>
          {/if}
        </dl>
        <p>{preview.reason}</p>
        <p class="muted">{t('priceGuestNotTold')}</p>
        <form method="POST" action={action('adjustPrice')}>
          <input type="hidden" name={target.name} value={target.value} />
          <input
            type="hidden"
            name="change"
            value={JSON.stringify(preview.change)}
          />
          <input type="hidden" name="reason" value={preview.reason} />
          <input
            type="hidden"
            name="reviewedTotalMinor"
            value={result.totalMinor}
          />
          <input
            type="hidden"
            name="reviewedRefundMinor"
            value={result.payments?.refundMinor ?? 0}
          />
          <input type="hidden" name="requestId" value={preview.requestId} />
          <label class="confirm">
            <input
              type="checkbox"
              name="confirmation"
              value="adjust"
              required
            />
            <span>{t('priceAttest')}</span>
          </label>
          <button type="submit" class="primary">{t('priceApply')}</button>
          <a href={cmsPath(`/admin/booking/reservations?${query}`)}>
            {t('priceDiscard')}
          </a>
        </form>
      </div>
    {:else if price.blockedBy}
      {#if price.blockedBy === 'adjustment-pending'}<p class="muted">
          {t('pricePendingHint')}
        </p>{:else if price.blockedBy === 'privacy'}<p class="muted">
          {t('priceErrorPrivacy')}
        </p>{/if}
    {:else}
      <div class="choices">
        <details name="price-change" open={draft?.kind === 'discount'}>
          <summary>{t('priceGiveDiscount')}</summary>
          <form method="POST" action={action('previewPrice')}>
            {@render hidden('discount')}
            <label>
              {t('priceAmount')}
              <input
                name="amount"
                required
                inputmode="decimal"
                autocomplete="off"
                value={draft?.kind === 'discount'
                  ? (draft.values.amount ?? '')
                  : ''}
              />
            </label>
            <label>
              {t('priceUnit')}
              <select
                name="unit"
                value={draft?.values.unit === 'percent' ? 'percent' : 'amount'}
              >
                <option value="amount">{price.currency}</option>
                <option value="percent">{t('pricePercent')}</option>
              </select>
            </label>
            {@render reasonField('discount')}
          </form>
        </details>
        <details name="price-change" open={draft?.kind === 'charge'}>
          <summary>{t('priceAddCharge')}</summary>
          <form method="POST" action={action('previewPrice')}>
            {@render hidden('charge')}
            <label>
              {t('priceAmount')} ({price.currency})
              <input
                name="amount"
                required
                inputmode="decimal"
                autocomplete="off"
                value={draft?.kind === 'charge'
                  ? (draft.values.amount ?? '')
                  : ''}
              />
            </label>
            {@render reasonField('charge')}
          </form>
        </details>
        <details name="price-change" open={draft?.kind === 'guests'}>
          <summary>{t('priceChangeGuests')}</summary>
          <form method="POST" action={action('previewPrice')}>
            {@render hidden('guests')}
            {#each [['adults', 1, 1000], ['children', 0, 1000], ['pets', 0, 2]] as const as [name, min, max] (name)}
              <label>
                {t(name)}
                <input
                  type="number"
                  {name}
                  {min}
                  {max}
                  required
                  value={draft?.kind === 'guests' && draft.values[name]
                    ? draft.values[name]
                    : price[name]}
                />
              </label>
            {/each}
            <label class="wide">
              {t('priceOwnChange')} ({price.currency})
              <input
                name="priceChange"
                inputmode="decimal"
                autocomplete="off"
                aria-describedby="price-own-hint"
                value={draft?.kind === 'guests'
                  ? (draft.values.priceChange ?? '')
                  : ''}
              />
            </label>
            <p id="price-own-hint" class="muted wide">
              {t('priceOwnChangeHint')}
            </p>
            {@render reasonField('guests')}
          </form>
        </details>
      </div>
    {/if}
  {/if}
</section>

<style>
  .price-changes {
    border-top: 1px solid var(--cms-admin-line);
    margin-top: 1.5rem;
    padding-top: 1.5rem;
  }
  h3,
  h4,
  p {
    margin: 0;
  }
  h3 {
    scroll-margin-top: 6rem;
    font-size: 1.1rem;
    font-weight: 650;
  }
  h4 {
    font-size: 1rem;
    font-weight: 650;
  }
  p {
    font-size: 0.875rem;
    line-height: 1.6;
    overflow-wrap: anywhere;
  }
  .muted {
    color: var(--cms-admin-muted);
  }
  ul {
    list-style: none;
    margin: 1rem 0 0;
    padding: 0;
  }
  li {
    padding: 0.75rem 0;
    border-bottom: 1px solid var(--cms-admin-line);
  }
  li > div {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
  }
  li strong {
    font-weight: 600;
  }
  .amount {
    white-space: nowrap;
  }
  .rejected .amount {
    text-decoration: line-through;
  }
  dl {
    margin: 1rem 0 0;
  }
  dl > div {
    display: flex;
    gap: 1rem;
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
    text-align: right;
  }
  .total :is(dt, dd) {
    color: var(--cms-admin-ink);
    font-size: 1rem;
    font-weight: 600;
  }
  .error {
    margin-top: 1rem;
    padding: 0.75rem 1rem;
    border: 1px solid var(--cms-admin-danger);
    border-radius: var(--cms-admin-radius-small);
  }
  .choices {
    margin-top: 1.25rem;
    border-top: 1px solid var(--cms-admin-line);
  }
  details:not(:last-child) {
    border-bottom: 1px solid var(--cms-admin-line);
  }
  summary {
    padding: 0.85rem 0;
    cursor: pointer;
    font-weight: 600;
  }
  form {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
    gap: 1rem;
    align-items: end;
    padding: 0.25rem 0 1.25rem;
  }
  .wide {
    grid-column: 1 / -1;
  }
  label {
    display: grid;
    gap: 0.4rem;
    font-size: 0.875rem;
  }
  input:not([type='checkbox']),
  select {
    box-sizing: border-box;
    width: 100%;
    min-height: 2.75rem;
    padding: 0.6rem;
    font: inherit;
    color: var(--cms-admin-ink);
    background: var(--cms-admin-panel);
    border: 1px solid var(--cms-admin-line);
    border-radius: var(--cms-admin-radius-small);
  }
  button {
    grid-column: 1 / -1;
    justify-self: start;
    padding: 0.7rem 1rem;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    color: var(--cms-admin-ink);
    background: var(--cms-admin-panel);
    border: 1px solid var(--cms-admin-line);
    border-radius: var(--cms-admin-radius-small);
  }
  .primary {
    color: var(--cms-admin-primary-contrast, #fff);
    background: var(--cms-admin-primary);
    border-color: var(--cms-admin-primary);
  }
  .review {
    margin-top: 1.25rem;
    padding: 1.25rem;
    border: 1px solid var(--cms-admin-line);
    border-radius: var(--cms-admin-radius-small);
    background: var(--cms-admin-bg);
  }
  .review p {
    margin-top: 0.75rem;
  }
  .review form {
    grid-template-columns: auto 1fr;
    align-items: center;
    padding: 1rem 0 0;
  }
  .confirm {
    grid-column: 1 / -1;
    display: flex;
    align-items: start;
    gap: 0.6rem;
    line-height: 1.5;
  }
  .confirm input {
    flex: none;
    margin: 0.2rem 0 0;
    width: 1.1rem;
    height: 1.1rem;
  }
  a {
    color: var(--cms-admin-ink);
    text-underline-offset: 0.2em;
  }
  :is(a, button, input, select, summary):focus-visible {
    outline: 3px solid var(--cms-admin-focus);
    outline-offset: 3px;
  }
</style>
