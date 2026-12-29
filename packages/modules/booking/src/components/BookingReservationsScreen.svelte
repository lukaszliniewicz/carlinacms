<script lang="ts">
  import BookingCancellationPanel from './BookingCancellationPanel.svelte';
  import BookingPricePanel from './BookingPricePanel.svelte';
  import BookingUnconfirmedRefundPanel from './BookingUnconfirmedRefundPanel.svelte';
  import { cmsPath } from '@carlinacms/sveltekit/paths';
  import { SvelteURLSearchParams } from 'svelte/reactivity';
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
  const awaiting = $derived(data.selectedAwaiting);
  const price = $derived(data.price);
  const party = $derived(data.currentPrice ?? price);
  const t = useInterfaceText(reservationsAdminText);
  const format = useInterfaceFormat();
  type ReservationsAdminTextKey = InterfaceTextKey<
    typeof reservationsAdminText
  >;
  const stateKeys = {
    confirmed: 'stateConfirmed',
    'checked-in': 'stateCheckedIn',
    completed: 'stateCompleted',
    cancelled: 'stateCancelled'
  } as const satisfies Record<string, ReservationsAdminTextKey>;
  const actionKeys = {
    checkIn: 'checkIn',
    complete: 'complete'
  } as const satisfies Record<string, ReservationsAdminTextKey>;
  const errorKeys = {
    invalid: 'errorInvalid',
    'not-found': 'errorNotFound',
    expired: 'errorExpired',
    unavailable: 'errorUnavailable',
    'invalid-action': 'errorInvalidAction',
    conflict: 'errorConflict',
    'action-unavailable': 'errorActionUnavailable',
    forbidden: 'errorForbidden',
    'cancellation-unavailable': 'cancellationUnavailable',
    'cancellation-price-pending': 'cancellationPricePending',
    'cancellation-changed': 'cancellationChanged'
  } as const satisfies Record<string, ReservationsAdminTextKey>;
  function errorText(code: string) {
    const key = errorKeys[code as keyof typeof errorKeys];
    return key ? t(key) : code;
  }
  const basePath = '/admin/booking/reservations';
  function href(id?: string, cursor = data.before) {
    const query = new SvelteURLSearchParams();
    if (id) query.set('reservationId', id);
    if (cursor) {
      query.set('beforeAt', cursor.createdAt);
      query.set('beforeId', cursor.id);
    }
    return `${basePath}?${query}${id ? '#reservation-detail' : ''}` as const;
  }
  function day(value: string) {
    return format.date(`${value}T12:00:00Z`, {
      dateStyle: 'medium',
      timeZone: 'UTC'
    });
  }
  function instant(value: string, timeZone = price?.timezone ?? 'UTC') {
    return format.date(value, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone
    });
  }
  function money(value: number, currency = price?.currency ?? 'EUR') {
    const { maximumFractionDigits: digits = 2 } = new Intl.NumberFormat('en', {
      style: 'currency',
      currency
    }).resolvedOptions();
    return format.number(value / 10 ** digits, { style: 'currency', currency });
  }
</script>

{#snippet stayDates(stay: {
  readonly arrival: string;
  readonly departure: string;
})}
  <span class="stay">
    <span class="sr-only">{t('arrival')} </span><time datetime={stay.arrival}>
      {day(stay.arrival)}
    </time><span class="until" aria-hidden="true">→</span><span class="sr-only">
      {t('departure')}
    </span><time datetime={stay.departure}>
      {day(stay.departure)}
    </time>
  </span>
{/snippet}

{#snippet guests(value: {
  readonly adults: number;
  readonly children: number;
  readonly pets: number;
})}
  <dl class="guests">
    {#each ['adults', 'children', 'pets'] as const as key (key)}
      <div>
        <dt>{t(key)}</dt>
        <dd>{format.number(value[key])}</dd>
      </div>
    {/each}
  </dl>
{/snippet}

<svelte:head>
  <title>{t('title')} · CarlinaCMS</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<section class="reservations" aria-labelledby="reservations-title">
  <header class="page-heading">
    <div>
      <h1 id="reservations-title">{t('title')}</h1>
      <p>{t('lifecycleIntro')}</p>
    </div>
    <form method="GET" action={cmsPath(basePath)} class="lookup">
      <label for="reservation-reference">{t('reference')}</label>
      <div>
        <input
          id="reservation-reference"
          name="reservationId"
          value={data.reference}
          maxlength="36"
          required
          autocomplete="off"
          spellcheck="false"
        /><button type="submit">{t('find')}</button>
      </div>
    </form>
  </header>

  {#if form?.error}<p class="notice" role="alert">
      {errorText(form.error)}
    </p>{/if}
  {#if data.error}<p class="notice" role="alert">
      {errorText(data.error)}
    </p>{/if}

  <div class="workspace">
    <aside aria-labelledby="reservation-list-title">
      {#if data.unconfirmedRefunds === null}
        <p class="empty awaiting">{t('refundsReadError')}</p>
      {:else if data.unconfirmedRefunds?.length}
        <section class="awaiting" aria-labelledby="refund-list-title">
          <div class="list-heading">
            <h2 id="refund-list-title">{t('refundsTitle')}</h2>
            <p>{t('refundsHint')}</p>
          </div>
          <nav class="reservation-list" aria-label={t('refundsTitle')}>
            {#each data.unconfirmedRefunds as refund (refund.refundId)}
              <a
                href={cmsPath(
                  `${basePath}?reservationId=${encodeURIComponent(refund.reservationId)}#unconfirmed-refunds`
                )}
              >
                {@render stayDates(refund)}
                <span class="reference">{refund.reservationId}</span>
                <span class="list-state">
                  {t('refundAmount')}: {money(
                    refund.amountMinor,
                    refund.currency
                  )}
                </span>
              </a>
            {/each}
          </nav>
        </section>
      {/if}
      {#if data.awaiting === null}
        <p class="empty awaiting">{t('awaitingReadError')}</p>
      {:else if data.awaiting?.length}
        <section class="awaiting" aria-labelledby="awaiting-list-title">
          <div class="list-heading">
            <h2 id="awaiting-list-title">{t('awaiting')}</h2>
            <p>{t('awaitingHint')}</p>
          </div>
          <nav class="reservation-list" aria-label={t('awaiting')}>
            {#each data.awaiting as booking (booking.intakeId)}
              {const current = $derived(
                awaiting?.intakeId === booking.intakeId
              )}
              <a
                href={cmsPath(
                  `${basePath}?intakeId=${encodeURIComponent(booking.intakeId)}#reservation-detail`
                )}
                class={{ selected: current }}
                aria-current={current ? 'page' : undefined}
              >
                {@render stayDates(booking)}
                <span>{booking.resourceLabel}</span>
                <span class="list-state">
                  {t('payBy')}: {instant(booking.payBy, booking.timezone)}
                </span>
              </a>
            {/each}
          </nav>
        </section>
      {/if}
      <div class="list-heading">
        <h2 id="reservation-list-title">{t('stays')}</h2>
        <p>{t('pageHint')}</p>
      </div>
      {#if data.items.length}
        <nav class="reservation-list" aria-label={t('stays')}>
          {#each data.items as reservation (reservation.id)}
            <a
              href={cmsPath(href(reservation.id))}
              class={{ selected: selected?.id === reservation.id }}
              aria-current={selected?.id === reservation.id
                ? 'page'
                : undefined}
            >
              {@render stayDates(reservation)}
              <span class="reference">{reservation.id}</span>
              <span class="list-state">{t(stateKeys[reservation.state])}</span>
            </a>
          {/each}
        </nav>
      {:else if !data.error}<p class="empty">{t('empty')}</p>{/if}
      <nav class="pagination" aria-label={t('stays')}>
        <a href={cmsPath(basePath)}>{t('latest')}</a>
        {#if data.next}<a href={cmsPath(href(undefined, data.next))}>
            {t('older')} <span aria-hidden="true">→</span>
          </a>{/if}
      </nav>
    </aside>

    <section class="detail" aria-labelledby="reservation-detail">
      {#if selected}
        <header class="detail-heading">
          <span class="badge">{t(stateKeys[selected.state])}</span>
          <h2 id="reservation-detail" tabindex="-1">
            {price?.resourceLabel ?? t('reference')}
          </h2>
          <p class="reference">{selected.id}</p>
        </header>
        <dl class="stay-facts">
          <div>
            <dt>{t('arrival')}</dt>
            <dd>
              <time datetime={selected.arrival}>{day(selected.arrival)}</time>
            </dd>
          </div>
          <div>
            <dt>{t('departure')}</dt>
            <dd>
              <time datetime={selected.departure}>
                {day(selected.departure)}
              </time>
            </dd>
          </div>
          <div>
            <dt>{t('confirmedAt')}</dt>
            <dd>
              <time datetime={selected.confirmedAt}>
                {instant(selected.confirmedAt)}
              </time>{#if !price}<small>UTC</small>{/if}
            </dd>
          </div>
          {#if selected.checkedInAt}<div>
              <dt>{t('checkedInAt')}</dt>
              <dd>
                <time datetime={selected.checkedInAt}>
                  {instant(selected.checkedInAt)}
                </time>{#if !price}<small>UTC</small>{/if}
              </dd>
            </div>{/if}
          {#if selected.completedAt}<div>
              <dt>{t('completedAt')}</dt>
              <dd>
                <time datetime={selected.completedAt}>
                  {instant(selected.completedAt)}
                </time>{#if !price}<small>UTC</small>{/if}
              </dd>
            </div>{/if}
          {#if selected.cancelledAt}<div>
              <dt>{t('cancelledAt')}</dt>
              <dd>
                <time datetime={selected.cancelledAt}>
                  {instant(selected.cancelledAt)}
                </time>{#if !price}<small>UTC</small>{/if}
              </dd>
            </div>{/if}
        </dl>
        {#if price}
          <p class="timezone">{t('timezone')}: {price.timezone}</p>
          {@render guests(party ?? price)}
          <section class="price" aria-labelledby="reservation-price">
            <h3 id="reservation-price">{t('price')}</h3>
            <dl>
              <div>
                <dt>{t('accommodation')}</dt>
                <dd>{money(price.accommodation)}</dd>
              </div>
              <div>
                <dt>{t('fees')}</dt>
                <dd>{money(price.fees)}</dd>
              </div>
              <div>
                <dt>{t('discount')}</dt>
                <dd>{money(-price.discount)}</dd>
              </div>
              <div class="total">
                <dt>{t('total')}</dt>
                <dd>{money(price.total)}</dd>
              </div>
            </dl>
            <p>{t('priceHint')}</p>
          </section>
          <BookingPricePanel {data} {form} />
        {/if}
        {#if price && !data.error && selected.state === 'confirmed' && !data.canCheckIn && !data.cancellation?.progress && !data.cancellation?.error}
          <p class="scope-note">{t('checkInHint')}</p>
        {/if}
        {#if price && !data.error && (selected.state === 'checked-in' || data.canCheckIn)}
          {const action = $derived(
            selected.state === 'confirmed' ? 'checkIn' : 'complete'
          )}
          {const retry = $derived(
            form?.retry?.action === action &&
              form.retry.reservationId === selected.id
              ? form.retry
              : undefined
          )}
          <form
            method="POST"
            action={`?/${action}&reservationId=${encodeURIComponent(selected.id)}`}
            class="stay-action"
          >
            <input type="hidden" name="reservationId" value={selected.id} />
            <input
              type="hidden"
              name="expectedVersion"
              value={retry?.expectedVersion ?? selected.version}
            />
            <input
              type="hidden"
              name="requestId"
              value={retry?.requestId ?? data.mutationRequestId}
            />
            <p>{t(action === 'checkIn' ? 'checkInHint' : 'completionHint')}</p>
            <label>
              <input
                type="checkbox"
                name="confirmation"
                value={action}
                required
              />
              <span>
                {t(
                  action === 'checkIn' ? 'confirmCheckIn' : 'confirmCompletion'
                )}
              </span>
            </label>
            <button type="submit">{t(actionKeys[action])}</button>
          </form>
        {/if}
        <p class="scope-note">{t('lifecycleNote')}</p>
        <BookingUnconfirmedRefundPanel {data} {form} />
        <BookingCancellationPanel {data} {form} />
      {:else if awaiting}
        <header class="detail-heading">
          <span class="badge waiting">{t('stateAwaiting')}</span>
          <h2 id="reservation-detail" tabindex="-1">
            {awaiting.resourceLabel}
          </h2>
          <p class="reference">{awaiting.intakeId}</p>
        </header>
        <dl class="stay-facts">
          <div>
            <dt>{t('arrival')}</dt>
            <dd>
              <time datetime={awaiting.arrival}>{day(awaiting.arrival)}</time>
            </dd>
          </div>
          <div>
            <dt>{t('departure')}</dt>
            <dd>
              <time datetime={awaiting.departure}>
                {day(awaiting.departure)}
              </time>
            </dd>
          </div>
          <div>
            <dt>{t('payBy')}</dt>
            <dd>
              <time datetime={awaiting.payBy}>
                {instant(awaiting.payBy, awaiting.timezone)}
              </time>
            </dd>
          </div>
          <div>
            <dt>{t('firstPayment')}</dt>
            <dd>{money(awaiting.dueMinor, awaiting.currency)}</dd>
          </div>
        </dl>
        <p class="timezone">{t('timezone')}: {awaiting.timezone}</p>
        {@render guests(party ?? awaiting)}
        <p class="scope-note">{t('awaitingNote')}</p>
        <BookingPricePanel {data} {form} />
      {:else}
        <h2 id="reservation-detail" tabindex="-1" class="empty-detail">
          {t('choose')}
        </h2>
      {/if}
    </section>
  </div>
</section>

<style>
  .reservations {
    color: var(--cms-admin-ink);
    max-width: 100rem;
    margin: 0 auto;
  }
  h1,
  h2,
  h3,
  p {
    margin: 0;
  }
  .page-heading {
    display: flex;
    align-items: end;
    justify-content: space-between;
    gap: 2rem;
    padding: 1rem 0 2rem;
  }
  h1 {
    font-family: var(--cms-admin-heading-font);
    font-size: clamp(2rem, 4vw, 3rem);
    font-weight: 550;
  }
  .page-heading p {
    color: var(--cms-admin-muted);
    margin-top: 0.65rem;
    line-height: 1.6;
    max-width: 40rem;
  }
  .lookup {
    display: grid;
    gap: 0.5rem;
    min-width: min(100%, 22rem);
    font-size: 0.875rem;
  }
  .lookup > div {
    display: flex;
    gap: 0.5rem;
  }
  input,
  button {
    font: inherit;
    border-radius: var(--cms-admin-radius-small);
    padding: 0.75rem;
  }
  input {
    min-width: 0;
    flex: 1;
    background: var(--cms-admin-panel);
    color: var(--cms-admin-ink);
    border: 1px solid var(--cms-admin-line);
  }
  button {
    color: var(--cms-admin-primary-contrast, #fff);
    background: var(--cms-admin-primary);
    border: 1px solid var(--cms-admin-primary);
    cursor: pointer;
  }
  a {
    color: var(--cms-admin-ink);
    text-underline-offset: 0.2em;
  }
  :is(a, button, input, h2):focus-visible {
    outline: 3px solid var(--cms-admin-focus);
    outline-offset: 3px;
  }
  .notice {
    padding: 1rem;
    margin-bottom: 1.5rem;
    border: 1px solid var(--cms-admin-line);
    border: 1px solid var(--cms-admin-danger);
    background: var(--cms-admin-panel);
  }
  .workspace {
    display: grid;
    grid-template-columns: minmax(16rem, 1fr) minmax(0, 1.8fr);
    border: 1px solid var(--cms-admin-line);
    border-radius: var(--cms-admin-radius);
    overflow: clip;
    background: var(--cms-admin-panel);
  }
  aside {
    border-right: 1px solid var(--cms-admin-line);
    min-width: 0;
  }
  p.awaiting {
    border-bottom: 1px solid var(--cms-admin-line);
  }
  .list-heading {
    padding: 1.5rem;
    border-bottom: 1px solid var(--cms-admin-line);
  }
  .list-heading h2 {
    font-size: 1.05rem;
    font-weight: 650;
  }
  .list-heading p {
    font-size: 0.8125rem;
    color: var(--cms-admin-muted);
    margin-top: 0.5rem;
  }
  .reservation-list {
    display: grid;
    max-height: 40rem;
    overflow-y: auto;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }
  .reservation-list a {
    display: grid;
    gap: 0.65rem;
    padding: 1.3rem 1.5rem;
    text-decoration: none;
    color: var(--cms-admin-ink);
    border-bottom: 1px solid var(--cms-admin-line);
    border-left: 3px solid transparent;
  }
  .reservation-list a:hover {
    background: var(--cms-admin-bg);
  }
  .reservation-list a.selected {
    background: var(--cms-admin-bg);
    border-color: var(--cms-admin-primary);
  }
  .stay {
    font-size: 0.88rem;
    line-height: 1.6;
    font-weight: 600;
  }
  .reference {
    font-family: monospace;
    font-size: 0.8125rem;
    color: var(--cms-admin-muted);
    overflow-wrap: anywhere;
  }
  .pagination {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 1rem;
    padding: 1.5rem;
    font-size: 0.875rem;
  }
  .empty {
    padding: 1.5rem;
    color: var(--cms-admin-muted);
    line-height: 1.6;
  }
  .detail {
    padding: clamp(1.4rem, 4vw, 3rem);
    min-width: 0;
  }
  .list-state {
    font-size: 0.8125rem;
    color: var(--cms-admin-muted);
  }
  .stay-action {
    display: grid;
    gap: 1rem;
    border-top: 1px solid var(--cms-admin-line);
    margin-top: 1.5rem;
    padding-top: 1.5rem;
  }
  .stay-action p,
  .stay-action label {
    font-size: 0.85rem;
    line-height: 1.6;
  }
  .stay-action p {
    color: var(--cms-admin-muted);
  }
  .stay-action label {
    display: flex;
    align-items: start;
    gap: 0.6rem;
  }
  .stay-action input[type='checkbox'] {
    flex: none;
    margin: 0.35rem 0 0;
    width: 1.1rem;
    height: 1.1rem;
  }
  .stay-action button {
    justify-self: start;
  }
  .badge {
    display: inline-block;
    border: 1px solid var(--cms-admin-line);
    border-radius: var(--cms-admin-radius-small);
    padding: 0.35rem 0.7rem;
    font-size: 0.8125rem;
    color: var(--cms-admin-success);
  }
  .until {
    margin-inline: 0.3em;
  }
  .badge.waiting {
    color: var(--cms-admin-ink);
  }
  .detail-heading h2 {
    scroll-margin-top: 6rem;
    font-family: var(--cms-admin-heading-font);
    font-size: clamp(1.6rem, 3vw, 2.4rem);
    margin: 1rem 0 0.7rem;
    overflow-wrap: anywhere;
  }
  dl {
    margin: 0;
  }
  .stay-facts {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1.5rem;
    margin: 2rem 0 1rem;
  }
  .stay-facts > div:nth-child(n + 3) {
    grid-column: 1 / -1;
  }
  dt {
    color: var(--cms-admin-muted);
    font-size: 0.875rem;
  }
  dd {
    margin: 0.5rem 0 0;
    font-size: 1rem;
  }
  dd small {
    margin-left: 0.4rem;
  }
  .timezone {
    color: var(--cms-admin-muted);
    font-size: 0.8125rem;
  }
  .guests {
    display: flex;
    gap: 2rem;
    padding: 1.5rem 0;
    margin-top: 1rem;
    border-top: 1px solid var(--cms-admin-line);
  }
  .price {
    border-top: 1px solid var(--cms-admin-line);
    padding-top: 1.5rem;
  }
  .price h3 {
    font-size: 1.1rem;
    font-weight: 650;
  }
  .price dl {
    margin-top: 1rem;
  }
  .price dl > div {
    display: flex;
    gap: 1rem;
    justify-content: space-between;
    align-items: baseline;
    padding: 0.5rem 0;
  }
  .price dd {
    margin: 0;
    white-space: nowrap;
  }
  .price .total {
    margin-top: 0.6rem;
    border-top: 1px solid var(--cms-admin-line);
    padding-top: 1rem;
  }
  .total dt,
  .total dd {
    font-weight: 600;
    color: var(--cms-admin-ink);
    font-size: 1rem;
  }
  .price p,
  .scope-note {
    font-size: 0.875rem;
    color: var(--cms-admin-muted);
    line-height: 1.6;
    margin-top: 1rem;
  }
  .scope-note {
    border-top: 1px solid var(--cms-admin-line);
    padding-top: 1.5rem;
    margin-top: 1.5rem;
  }
  .empty-detail {
    color: var(--cms-admin-muted);
    font-size: 1rem;
    font-weight: 400;
    line-height: 1.7;
    padding: 4rem 0;
  }
  @media (max-width: 1000px) {
    .page-heading {
      align-items: stretch;
      flex-direction: column;
    }
  }
  @media (max-width: 700px) {
    .reservation-list {
      max-height: 20rem;
    }
    .workspace {
      grid-template-columns: 1fr;
    }
    aside {
      border-right: 0;
      border-bottom: 1px solid var(--cms-admin-line);
    }
    .lookup > div {
      flex-wrap: wrap;
    }
    .lookup input {
      flex-basis: 12rem;
    }
    .stay-facts {
      gap: 1rem;
    }
  }
</style>
