<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/kit-compat';
  import type { BookingCommunicationStatusItems } from '../server/admin-communication';
  import { reservationsAdminText } from './reservations-admin.text';
  import type { InterfaceTextKey } from '@carlinacms/sveltekit/i18n/interface-text';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  const {
    items,
    unavailable = false
  }: {
    items: BookingCommunicationStatusItems;
    unavailable?: boolean;
  } = $props();
  const t = useInterfaceText(reservationsAdminText);
  const format = useInterfaceFormat();
  type ReservationsAdminTextKey = InterfaceTextKey<
    typeof reservationsAdminText
  >;
  const stateKeys = {
    queued: 'communicationStateQueued',
    sending: 'communicationStateSending',
    accepted: 'communicationStateAccepted',
    failed: 'communicationStateFailed',
    uncertain: 'communicationStateUncertain',
    suppressed: 'communicationStateSuppressed'
  } as const satisfies Record<string, ReservationsAdminTextKey>;
  function topic(value: string) {
    const internal = value.includes('internal-notification');
    if (value.startsWith('reservation-cancellation'))
      return t(
        internal
          ? 'communicationTopicCancellationInternal'
          : 'communicationCancellation'
      );
    if (value.startsWith('payment-'))
      return t(
        internal
          ? 'communicationTopicReminderInternal'
          : 'communicationReminder'
      );
    return t(
      internal
        ? 'communicationTopicConfirmationInternal'
        : 'communicationConfirmation'
    );
  }
  function state(value: string) {
    const key = stateKeys[value as keyof typeof stateKeys];
    return key ? t(key) : t('communicationNeedsReview');
  }
</script>

<section aria-labelledby="booking-message-status-title">
  <h2 id="booking-message-status-title">{t('communicationTitle')}</h2>
  <p>{t('communicationNotice')}</p>
  {#if unavailable}
    <p role="status">{t('communicationUnavailable')}</p>
  {:else if items.length === 0}
    <p>{t('communicationEmpty')}</p>
  {:else}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to focus the horizontal scroll region.) -->
    <div
      class="table-scroll"
      tabindex="0"
      role="region"
      aria-label={t('communicationTitle')}
    >
      <table>
        <thead>
          <tr>
            <th scope="col">{t('communicationReservation')}</th><th scope="col">
              {t('communicationKind')}
            </th><th scope="col">{t('communicationState')}</th><th scope="col">
              {t('communicationAttempts')}
            </th>
          </tr>
        </thead>
        <tbody>
          {#each items as item (item.dispatchId)}
            <tr>
              <td>
                <a
                  href={cmsPath(
                    `/admin/booking/reservations?reservationId=${encodeURIComponent(item.reservationId)}`
                  )}
                >
                  {item.reservationId}
                </a>
              </td>
              <td>{topic(item.topic)}</td>
              <td>
                {state(item.state)}{#if item.needsReview}<strong>
                    · {t('communicationNeedsReview')}
                  </strong>{/if}
              </td>
              <td>{format.number(item.attempts)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</section>

<style>
  section {
    margin-block: 2rem;
  }
  .table-scroll {
    overflow-x: auto;
    max-width: 100%;
  }
  table {
    border-collapse: collapse;
    width: 100%;
  }
  th,
  td {
    text-align: start;
    padding: 0.75rem;
    border-bottom: 1px solid var(--cms-admin-border, #888);
  }
  td:first-child {
    overflow-wrap: anywhere;
    min-width: 10rem;
  }
  strong {
    font-weight: 700;
  }
</style>
