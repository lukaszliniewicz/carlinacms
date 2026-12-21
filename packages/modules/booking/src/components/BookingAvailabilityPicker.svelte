<script lang="ts">
  import { tick, untrack } from 'svelte';
  import type { BookingPublicAvailabilityProjection } from '../public/availability';
  import {
    bookingCivilDateFromDay,
    bookingCivilDay,
    bookingDateIsUnavailable,
    bookingMonthDays,
    bookingMonthFromDate,
    bookingStayIsAvailable,
    bookingStayNights,
    offsetBookingMonth,
    type BookingCalendarMonth
  } from './booking-availability-calendar';

  interface BookingAvailabilityPickerMessages {
    readonly calendarMode: string;
    readonly compactMode: string;
    readonly arrival: string;
    readonly departure: string;
    readonly previousMonth: string;
    readonly nextMonth: string;
    readonly chooseArrival: string;
    readonly chooseDeparture: string;
    readonly clearDates: string;
    readonly available: string;
    readonly unavailable: string;
    readonly past?: string;
    readonly selectedArrival: string;
    readonly selectedDeparture: string;
    readonly availabilityUpdated: string;
    readonly manualHint: string;
    readonly nightlyRate?: string;
  }

  /* eslint-disable prefer-const -- Read-only and writable bindable props share one reactive declaration. */
  let {
    availability,
    locale,
    today,
    arrivalName,
    departureName,
    arrivalValue = $bindable(''),
    departureValue = $bindable(''),
    initialMode = 'calendar',
    minimumStayNights = 1,
    maximumStayNights,
    weekStartsOn = 1,
    messages,
    formatNights,
    formatNightlyRate,
    arrivalErrorId,
    departureErrorId
  }: {
    availability: BookingPublicAvailabilityProjection;
    locale: string;
    /** Server-projected civil date in the booking resource timezone. */
    today: string;
    arrivalName: string;
    departureName: string;
    arrivalValue?: string;
    departureValue?: string;
    initialMode?: 'calendar' | 'compact';
    minimumStayNights?: number;
    maximumStayNights?: number;
    weekStartsOn?: 0 | 1;
    messages: BookingAvailabilityPickerMessages;
    formatNights: (count: number) => string;
    /** Required to display v2 minor-unit prices; omitted for a dates-only UI. */
    formatNightlyRate?: (amountMinor: number, currency: string) => string;
    arrivalErrorId?: string;
    departureErrorId?: string;
  } = $props();
  /* eslint-enable prefer-const */

  const firstBookableDate = $derived(
    (bookingCivilDay(today) ?? 0) >
      (bookingCivilDay(availability.rangeStartDate) ?? 0)
      ? today
      : availability.rangeStartDate
  );
  const initialMonth = untrack(
    () =>
      bookingMonthFromDate(arrivalValue) ??
      bookingMonthFromDate(firstBookableDate) ?? { year: 1970, month: 1 }
  );
  let mode = $state<'calendar' | 'compact'>(untrack(() => initialMode));
  let visibleMonth = $state<BookingCalendarMonth>(initialMonth);
  let focusedDate = $state(
    untrack(() =>
      bookingCivilDay(arrivalValue) === undefined
        ? firstBookableDate
        : arrivalValue
    )
  );
  let root = $state<HTMLElement>();
  let dragPointerId = $state<number>();
  let dragAnchor = $state('');
  let dragMoved = $state(false);
  let suppressNextClick = $state(false);

  const phase = $derived(
    arrivalValue && !departureValue ? 'departure' : 'arrival'
  );
  const visibleMonths = $derived([
    visibleMonth,
    offsetBookingMonth(visibleMonth, 1)
  ]);
  const selectedNights = $derived(
    bookingStayNights(arrivalValue, departureValue)
  );
  const nightlyRateIndex = $derived.by(() =>
    availability.contractVersion === 'booking-public-availability-v2'
      ? new Map(
          availability.nightlyRates.rates.map((rate) => [
            rate.date,
            rate.amountMinor
          ])
        )
      : new Map<string, number>()
  );
  const lastArrivalDate = $derived.by(() => {
    const end = bookingCivilDay(availability.rangeEndDate);
    return end === undefined
      ? availability.rangeEndDate
      : bookingCivilDateFromDay(end - Math.max(1, minimumStayNights));
  });
  const firstDepartureDate = $derived.by(() => {
    const arrival = bookingCivilDay(arrivalValue);
    return arrival === undefined
      ? firstBookableDate
      : bookingCivilDateFromDay(arrival + Math.max(1, minimumStayNights));
  });

  const monthFormatter = $derived(
    new Intl.DateTimeFormat(locale, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC'
    })
  );
  const dayFormatter = $derived(
    new Intl.DateTimeFormat(locale, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC'
    })
  );
  const selectedDateFormatter = $derived(
    new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC'
    })
  );
  // Validation responses preserve rejected field values for correction.
  // Only real civil dates may reach Intl's date formatter.
  const selectedRangeLabel = $derived(
    bookingCivilDay(arrivalValue) !== undefined &&
      bookingCivilDay(departureValue) !== undefined
      ? `${selectedDateFormatter.format(utcDate(arrivalValue))} → ${selectedDateFormatter.format(utcDate(departureValue))}`
      : undefined
  );
  const weekdayFormatter = $derived(
    new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      timeZone: 'UTC'
    })
  );

  function utcDate(value: string): Date {
    const [year, month, day] = value.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day));
  }

  function monthLabel(month: BookingCalendarMonth): string {
    return monthFormatter.format(
      new Date(Date.UTC(month.year, month.month - 1, 1))
    );
  }

  function weekdayLabels(): readonly string[] {
    const sunday = bookingCivilDay('2026-08-30')!;
    return Array.from({ length: 7 }, (_, index) => {
      const offset = (weekStartsOn + index) % 7;
      return weekdayFormatter.format(
        utcDate(bookingCivilDateFromDay(sunday + offset))
      );
    });
  }

  const weekdays = $derived(weekdayLabels());

  function withinPublicRange(value: string, asDeparture = false): boolean {
    const day = bookingCivilDay(value);
    const start = bookingCivilDay(firstBookableDate);
    const end = bookingCivilDay(availability.rangeEndDate);
    return (
      day !== undefined &&
      start !== undefined &&
      end !== undefined &&
      day >= start &&
      (asDeparture ? day <= end : day < end)
    );
  }

  function arrivalCanBeSelected(value: string): boolean {
    return (
      withinPublicRange(value) &&
      !bookingDateIsUnavailable(value, availability.unavailableIntervals)
    );
  }

  function departureCanBeSelected(arrival: string, value: string): boolean {
    const nights = bookingStayNights(arrival, value);
    return (
      withinPublicRange(value, true) &&
      nights !== undefined &&
      nights >= minimumStayNights &&
      (maximumStayNights === undefined || nights <= maximumStayNights) &&
      bookingStayIsAvailable(arrival, value, availability.unavailableIntervals)
    );
  }

  function dateCanBeSelected(value: string): boolean {
    return phase === 'arrival'
      ? arrivalCanBeSelected(value)
      : departureCanBeSelected(arrivalValue, value) ||
          arrivalCanBeSelected(value);
  }

  function chooseDate(value: string): void {
    if (phase === 'arrival') {
      if (!arrivalCanBeSelected(value)) return;
      arrivalValue = value;
      departureValue = '';
    } else if (departureCanBeSelected(arrivalValue, value)) {
      departureValue = value;
    } else if (arrivalCanBeSelected(value)) {
      // A second click before the current arrival starts a new range instead
      // of leaving the calendar apparently unresponsive.
      arrivalValue = value;
      departureValue = '';
    } else {
      return;
    }
    focusedDate = value;
  }

  function selectDraggedRange(anchor: string, target: string): void {
    const anchorDay = bookingCivilDay(anchor);
    const targetDay = bookingCivilDay(target);
    if (anchorDay === undefined || targetDay === undefined) return;
    const arrival = anchorDay <= targetDay ? anchor : target;
    const departure = anchorDay <= targetDay ? target : anchor;
    if (!arrivalCanBeSelected(arrival)) return;
    arrivalValue = arrival;
    departureValue =
      arrival === departure || !departureCanBeSelected(arrival, departure)
        ? ''
        : departure;
    focusedDate = target;
  }

  function beginRangeSelection(event: PointerEvent, value: string): void {
    if (
      !event.isPrimary ||
      (event.pointerType === 'mouse' && event.button !== 0)
    )
      return;
    if (!arrivalCanBeSelected(value)) return;
    dragPointerId = event.pointerId;
    dragAnchor = value;
    dragMoved = false;
    (event.currentTarget as HTMLButtonElement).setPointerCapture?.(
      event.pointerId
    );
  }

  function pointerDate(event: PointerEvent): string | undefined {
    const pointed =
      document.elementFromPoint?.(event.clientX, event.clientY) ??
      (event.target instanceof Element ? event.target : undefined);
    const button = pointed?.closest<HTMLButtonElement>('[data-booking-date]');
    return button && root?.contains(button)
      ? button.dataset.bookingDate
      : undefined;
  }

  function moveRangeSelection(event: PointerEvent): void {
    if (dragPointerId === undefined || event.pointerId !== dragPointerId)
      return;
    const value = pointerDate(event);
    if (!value || value === dragAnchor) return;
    dragMoved = true;
    event.preventDefault();
    selectDraggedRange(dragAnchor, value);
  }

  function endRangeSelection(event: PointerEvent): void {
    if (dragPointerId === undefined || event.pointerId !== dragPointerId)
      return;
    if (dragMoved) {
      suppressNextClick = true;
      event.preventDefault();
      setTimeout(() => (suppressNextClick = false), 0);
    }
    const target = event.target;
    if (
      target instanceof Element &&
      target.hasPointerCapture?.(event.pointerId)
    ) {
      target.releasePointerCapture(event.pointerId);
    }
    dragPointerId = undefined;
    dragAnchor = '';
    dragMoved = false;
  }

  function clickDate(value: string): void {
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    chooseDate(value);
  }

  function isInsideSelection(value: string): boolean {
    const valueDay = bookingCivilDay(value);
    const arrivalDay = bookingCivilDay(arrivalValue);
    const departureDay = bookingCivilDay(departureValue);
    return (
      valueDay !== undefined &&
      arrivalDay !== undefined &&
      departureDay !== undefined &&
      valueDay > arrivalDay &&
      valueDay < departureDay
    );
  }

  function dateLabel(value: string): string {
    const state =
      value === arrivalValue
        ? messages.selectedArrival
        : value === departureValue
          ? messages.selectedDeparture
          : dateIsPast(value)
            ? (messages.past ?? messages.unavailable)
            : bookingDateIsUnavailable(value, availability.unavailableIntervals)
              ? messages.unavailable
              : messages.available;
    const rate = nightlyRateText(value);
    return `${dayFormatter.format(utcDate(value))}, ${state}${rate ? `, ${rate}${messages.nightlyRate ? `, ${messages.nightlyRate}` : ''}` : ''}`;
  }

  function dateIsPast(value: string): boolean {
    const valueDay = bookingCivilDay(value);
    const todayDay = bookingCivilDay(today);
    return (
      valueDay !== undefined && todayDay !== undefined && valueDay < todayDay
    );
  }

  function nightlyRateText(value: string): string | undefined {
    if (
      !formatNightlyRate ||
      availability.contractVersion !== 'booking-public-availability-v2' ||
      bookingDateIsUnavailable(value, availability.unavailableIntervals)
    )
      return undefined;
    const amountMinor = nightlyRateIndex.get(value);
    return amountMinor === undefined
      ? undefined
      : formatNightlyRate(amountMinor, availability.nightlyRates.currency);
  }

  function changeMonth(offset: number): void {
    visibleMonth = offsetBookingMonth(visibleMonth, offset);
  }

  async function focusCalendarDate(value: string): Promise<void> {
    const month = bookingMonthFromDate(value);
    if (!month) return;
    const second = offsetBookingMonth(visibleMonth, 1);
    const visible =
      (month.year === visibleMonth.year &&
        month.month === visibleMonth.month) ||
      (month.year === second.year && month.month === second.month);
    if (!visible) visibleMonth = month;
    focusedDate = value;
    await tick();
    let button = root?.querySelector<HTMLButtonElement>(
      `[data-booking-date="${value}"]`
    );
    // The second desktop month is deliberately hidden at the mobile breakpoint.
    // If keyboard navigation reaches it, make it the primary month before focusing.
    if (button && button.offsetParent === null) {
      visibleMonth = month;
      await tick();
      button = root?.querySelector<HTMLButtonElement>(
        `[data-booking-date="${value}"]`
      );
    }
    button?.focus();
  }

  function dateInMonthWithClampedDay(
    month: BookingCalendarMonth,
    day: number
  ): string {
    const first = `${String(month.year).padStart(4, '0')}-${String(month.month).padStart(2, '0')}-01`;
    const next = offsetBookingMonth(month, 1);
    const nextFirst = `${String(next.year).padStart(4, '0')}-${String(next.month).padStart(2, '0')}-01`;
    const lastDay =
      (bookingCivilDay(nextFirst) ?? bookingCivilDay(first) ?? 1) - 1;
    const firstDay = bookingCivilDay(first) ?? lastDay;
    const daysInMonth = lastDay - firstDay + 1;
    return `${first.slice(0, 8)}${String(Math.min(day, daysInMonth)).padStart(2, '0')}`;
  }

  function keyboardTarget(
    event: KeyboardEvent,
    value: string
  ): string | undefined {
    const day = bookingCivilDay(value);
    if (day === undefined) return undefined;
    switch (event.key) {
      case 'ArrowLeft':
        return bookingCivilDateFromDay(day - 1);
      case 'ArrowRight':
        return bookingCivilDateFromDay(day + 1);
      case 'ArrowUp':
        return bookingCivilDateFromDay(day - 7);
      case 'ArrowDown':
        return bookingCivilDateFromDay(day + 7);
      case 'Home':
        return bookingCivilDateFromDay(
          day - ((day + 4 - weekStartsOn + 7) % 7)
        );
      case 'End':
        return bookingCivilDateFromDay(
          day + (6 - ((day + 4 - weekStartsOn + 7) % 7))
        );
      case 'PageUp': {
        const month = bookingMonthFromDate(value);
        if (!month) return undefined;
        return dateInMonthWithClampedDay(
          offsetBookingMonth(month, -1),
          Number(value.slice(8, 10))
        );
      }
      case 'PageDown': {
        const month = bookingMonthFromDate(value);
        if (!month) return undefined;
        return dateInMonthWithClampedDay(
          offsetBookingMonth(month, 1),
          Number(value.slice(8, 10))
        );
      }
      default:
        return undefined;
    }
  }

  function onCalendarKeydown(event: KeyboardEvent, value: string): void {
    const target = keyboardTarget(event, value);
    if (!target || bookingCivilDay(target) === undefined) return;
    event.preventDefault();
    void focusCalendarDate(target);
  }

  function clearDates(): void {
    arrivalValue = '';
    departureValue = '';
    focusedDate = firstBookableDate;
  }

  function syncMonthFromInput(value: string): void {
    const month = bookingMonthFromDate(value);
    if (month) {
      visibleMonth = month;
      focusedDate = value;
    }
  }
</script>

<section
  class="booking-availability-picker"
  bind:this={root}
  aria-label={messages.calendarMode}
  onpointermove={moveRangeSelection}
  onpointerup={endRangeSelection}
  onpointercancel={endRangeSelection}
>
  <div
    class="booking-date-mode"
    role="group"
    aria-label={messages.calendarMode}
  >
    <button
      type="button"
      class={{ active: mode === 'calendar' }}
      aria-pressed={mode === 'calendar'}
      onclick={() => (mode = 'calendar')}
    >
      {messages.calendarMode}
    </button>
    <button
      type="button"
      class={{ active: mode === 'compact' }}
      aria-pressed={mode === 'compact'}
      onclick={() => (mode = 'compact')}
    >
      {messages.compactMode}
    </button>
  </div>

  {#if mode === 'compact'}
    <div class="booking-date-inputs">
      <label>
        <span>{messages.arrival}</span>
        <input
          type="date"
          name={arrivalName}
          min={firstBookableDate}
          max={lastArrivalDate}
          bind:value={arrivalValue}
          aria-describedby={arrivalErrorId}
          aria-invalid={arrivalErrorId ? 'true' : undefined}
          onchange={() => syncMonthFromInput(arrivalValue)}
          required
        />
      </label>
      <span class="booking-date-arrow" aria-hidden="true">→</span>
      <label>
        <span>{messages.departure}</span>
        <input
          type="date"
          name={departureName}
          min={firstDepartureDate}
          max={availability.rangeEndDate}
          bind:value={departureValue}
          aria-describedby={departureErrorId}
          aria-invalid={departureErrorId ? 'true' : undefined}
          onchange={() => syncMonthFromInput(departureValue)}
          required
        />
      </label>
      {#if selectedNights !== undefined}
        <p class="booking-night-count" aria-live="polite">
          {formatNights(selectedNights)}
        </p>
      {/if}
    </div>
    <p class="booking-manual-hint">{messages.manualHint}</p>
  {:else}
    <input type="hidden" name={arrivalName} value={arrivalValue} />
    <input type="hidden" name={departureName} value={departureValue} />
    <div class="booking-calendar-heading">
      <div>
        <p aria-live="polite">
          {selectedRangeLabel ??
            (phase === 'arrival'
              ? messages.chooseArrival
              : messages.chooseDeparture)}
        </p>
        {#if selectedNights !== undefined}
          <span class="booking-night-count" aria-live="polite">
            {formatNights(selectedNights)}
          </span>
        {/if}
      </div>
      <button
        type="button"
        onclick={clearDates}
        disabled={!arrivalValue && !departureValue}
      >
        {messages.clearDates}
      </button>
    </div>
    <div
      class={[
        'booking-calendar-frame',
        {
          'with-nightly-rates':
            availability.contractVersion === 'booking-public-availability-v2' &&
            formatNightlyRate !== undefined
        }
      ]}
    >
      <div class="booking-calendar-navigation">
        <button
          class="previous"
          type="button"
          aria-label={messages.previousMonth}
          onclick={() => changeMonth(-1)}
        >
          ←
        </button>
        <button
          class="next"
          type="button"
          aria-label={messages.nextMonth}
          onclick={() => changeMonth(1)}
        >
          →
        </button>
      </div>
      <div class="booking-calendar-months">
        {#each visibleMonths as month, monthIndex (`${month.year}-${month.month}`)}
          <div
            class={['booking-calendar-month', { secondary: monthIndex === 1 }]}
          >
            <h3>{monthLabel(month)}</h3>
            <table>
              <thead>
                <tr>
                  {#each weekdays as weekday, weekdayIndex (weekdayIndex)}<th
                      scope="col"
                    >
                      <abbr title={weekday}>{weekday}</abbr>
                    </th>{/each}
                </tr>
              </thead>
              <tbody>
                {#each Array.from({ length: 6 }, (_, row) => row) as row (row)}
                  <tr>
                    {#each bookingMonthDays(month, weekStartsOn).slice(row * 7, row * 7 + 7) as date, cellIndex (date ?? `empty-${cellIndex}`)}
                      <td class={{ empty: !date }}>
                        {#if date}
                          {const selectable = $derived(dateCanBeSelected(date))}
                          {const unavailable = $derived(
                            bookingDateIsUnavailable(
                              date,
                              availability.unavailableIntervals
                            )
                          )}
                          {const past = $derived(dateIsPast(date))}
                          {const nightlyRate = $derived(nightlyRateText(date))}
                          <button
                            type="button"
                            data-booking-date={date}
                            class={{
                              unavailable,
                              past,
                              selectable,
                              arrival: date === arrivalValue,
                              departure: date === departureValue,
                              'in-range': isInsideSelection(date),
                              'with-rate': nightlyRate !== undefined
                            }}
                            aria-label={dateLabel(date)}
                            aria-disabled={!selectable}
                            aria-pressed={date === arrivalValue ||
                              date === departureValue}
                            aria-current={date === today ? 'date' : undefined}
                            tabindex={date === focusedDate ? 0 : -1}
                            onclick={() => clickDate(date)}
                            onpointerdown={(event) =>
                              beginRangeSelection(event, date)}
                            onfocus={() => (focusedDate = date)}
                            onkeydown={(event) =>
                              onCalendarKeydown(event, date)}
                          >
                            <span class="booking-day-number">
                              {Number(date.slice(8, 10))}
                            </span>
                            {#if nightlyRate}<span class="booking-day-rate">
                                {nightlyRate}
                              </span>{/if}
                          </button>
                        {/if}
                      </td>
                    {/each}
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/each}
      </div>
    </div>
    <footer class="booking-calendar-legend">
      <span>
        <i class="available" aria-hidden="true"></i>{messages.available}
      </span>
      <span>
        <i class="unavailable" aria-hidden="true"></i>{messages.unavailable}
      </span>
      {#if availability.contractVersion === 'booking-public-availability-v2' && formatNightlyRate && messages.nightlyRate}
        <span class="booking-rate-meaning">{messages.nightlyRate}</span>
      {/if}
      <time datetime={availability.generatedAt}>
        {messages.availabilityUpdated}
      </time>
    </footer>
  {/if}
</section>

<style>
  .booking-availability-picker {
    --booking-picker-surface: var(--cms-color-surface, Canvas);
    --booking-picker-text: var(--cms-color-text, CanvasText);
    --booking-picker-muted: color-mix(
      in srgb,
      var(--booking-picker-text) 62%,
      transparent
    );
    --booking-picker-line: color-mix(
      in srgb,
      var(--booking-picker-text) 20%,
      transparent
    );
    --booking-picker-soft: color-mix(
      in srgb,
      var(--booking-picker-text) 8%,
      transparent
    );
    --booking-picker-accent: var(
      --cms-color-primary,
      var(--booking-picker-text)
    );
    --booking-picker-on-accent: var(
      --cms-color-primary-contrast,
      var(--booking-picker-surface)
    );
    color: var(--booking-picker-text);
  }

  button,
  input {
    box-sizing: border-box;
    font: inherit;
    color: inherit;
  }
  button {
    cursor: pointer;
  }
  button:disabled {
    cursor: default;
    opacity: 0.45;
  }
  button:focus-visible,
  input:focus-visible {
    outline: 3px solid var(--cms-color-focus, Highlight);
    outline-offset: 3px;
  }

  .booking-date-mode {
    display: inline-flex;
    gap: 0.2rem;
    padding: 0.2rem;
    border: 1px solid var(--booking-picker-line);
    border-radius: 999px;
    background: var(--booking-picker-soft);
  }
  .booking-date-mode button {
    min-height: 2.35rem;
    padding: 0.45rem 0.9rem;
    border: 0;
    border-radius: 999px;
    background: transparent;
  }
  .booking-date-mode button.active {
    background: var(--booking-picker-text);
    color: var(--booking-picker-surface);
  }

  .booking-date-inputs {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) auto;
    align-items: end;
    gap: 0.8rem;
    margin: 1.25rem 0 0;
  }
  .booking-date-inputs label {
    display: grid;
    gap: 0.42rem;
  }
  .booking-date-inputs label > span {
    color: var(--booking-picker-muted);
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .booking-date-inputs input {
    width: 100%;
    min-height: 3.25rem;
    padding: 0.65rem 0.75rem;
    border: 1px solid var(--booking-picker-line);
    border-radius: 0.25rem;
    background: var(--booking-picker-surface);
  }
  .booking-date-arrow {
    align-self: center;
    color: var(--booking-picker-muted);
  }
  .booking-night-count {
    align-self: center;
    margin: 1.1rem 0 0;
    color: var(--booking-picker-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .booking-manual-hint {
    margin: 0.8rem 0 0;
    color: var(--booking-picker-muted);
  }

  .booking-calendar-heading,
  .booking-calendar-legend {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .booking-calendar-heading {
    gap: 1rem;
    margin-top: 1.8rem;
    padding-top: 1rem;
    border-top: 1px solid var(--booking-picker-line);
  }
  .booking-calendar-heading > div {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.35rem 0.8rem;
  }
  .booking-calendar-heading p {
    margin: 0;
    font-weight: 650;
  }
  .booking-calendar-heading .booking-night-count {
    margin: 0;
    font-size: 0.82rem;
  }
  .booking-calendar-heading button {
    padding: 0.3rem 0;
    border: 0;
    border-bottom: 1px solid currentColor;
    background: transparent;
    color: var(--booking-picker-muted);
  }
  .booking-calendar-frame {
    display: grid;
    grid-template-columns: 2.75rem minmax(0, 1fr) 2.75rem;
    gap: 0.85rem;
    align-items: start;
    margin-top: 0.9rem;
  }
  .booking-calendar-navigation {
    display: contents;
  }
  .booking-calendar-navigation button {
    display: grid;
    width: 2.75rem;
    height: 2.75rem;
    place-items: center;
    border: 1px solid var(--booking-picker-line);
    border-radius: 50%;
    background: transparent;
  }
  .booking-calendar-navigation .previous {
    grid-column: 1;
    grid-row: 1;
  }
  .booking-calendar-navigation .next {
    grid-column: 3;
    grid-row: 1;
  }
  .booking-calendar-months {
    display: grid;
    grid-column: 2;
    grid-row: 1;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: clamp(1.5rem, 5vw, 4rem);
  }
  .booking-calendar-month h3 {
    display: grid;
    min-height: 2.75rem;
    margin: 0 0 0.65rem;
    place-items: center;
    text-align: center;
    font-size: 1rem;
    font-weight: 650;
    text-transform: capitalize;
  }
  table {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
  }
  th {
    height: 2rem;
    color: var(--booking-picker-muted);
    font-size: 0.72rem;
    font-weight: 600;
    text-align: center;
    text-transform: uppercase;
  }
  th abbr {
    text-decoration: none;
  }
  td {
    height: clamp(2.5rem, 5vw, 3.4rem);
    padding: 0;
    text-align: center;
  }
  .booking-calendar-frame.with-nightly-rates td {
    height: clamp(3.55rem, 6vw, 4.15rem);
  }
  td button {
    position: relative;
    z-index: 1;
    width: 2.55rem;
    height: 2.55rem;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 50%;
    background: transparent;
    font-variant-numeric: tabular-nums;
    touch-action: none;
    user-select: none;
  }
  td button.with-rate {
    display: inline-flex;
    width: calc(100% - 0.18rem);
    max-width: 4.25rem;
    height: 3.35rem;
    padding: 0.28rem 0.08rem 0.24rem;
    border-radius: 0.35rem;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.08rem;
  }
  .booking-day-number {
    line-height: 1;
  }
  .booking-day-rate {
    overflow: hidden;
    max-width: 100%;
    color: var(--booking-picker-muted);
    font-size: 0.61rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.15;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  td button:hover.selectable {
    border-color: var(--booking-picker-text);
  }
  td button[aria-current='date']::after {
    position: absolute;
    right: 0.47rem;
    bottom: 0.32rem;
    left: 0.47rem;
    height: 1px;
    background: currentColor;
    content: '';
  }
  td button.unavailable {
    color: color-mix(in srgb, var(--booking-picker-text) 35%, transparent);
    text-decoration: line-through;
    text-decoration-thickness: 1px;
  }
  td button.past {
    color: color-mix(in srgb, var(--booking-picker-text) 18%, transparent);
    cursor: default;
    text-decoration: none;
  }
  td button.in-range::before {
    position: absolute;
    z-index: -1;
    inset: 0 -0.7rem;
    background: var(--booking-picker-soft);
    content: '';
  }
  td button.arrival,
  td button.departure {
    border-color: var(--booking-picker-accent);
    background: var(--booking-picker-accent);
    color: var(--booking-picker-on-accent);
    text-decoration: none;
  }
  td button.arrival .booking-day-rate,
  td button.departure .booking-day-rate {
    color: inherit;
  }
  .booking-calendar-legend {
    flex-wrap: wrap;
    gap: 0.8rem 1.25rem;
    margin-top: 1.25rem;
    padding-top: 1rem;
    border-top: 1px solid var(--booking-picker-line);
    color: var(--booking-picker-muted);
    font-size: 0.78rem;
  }
  .booking-calendar-legend span {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
  }
  .booking-calendar-legend i {
    display: block;
    width: 0.7rem;
    height: 0.7rem;
    border-radius: 50%;
  }
  .booking-calendar-legend i.available {
    border: 1px solid var(--booking-picker-muted);
  }
  .booking-calendar-legend i.unavailable {
    background: var(--booking-picker-line);
  }
  .booking-rate-meaning::before {
    content: '· ';
  }
  .booking-calendar-legend time {
    margin-left: auto;
  }

  @media (max-width: 48rem) {
    .booking-date-inputs {
      grid-template-columns: 1fr 1fr;
    }
    .booking-date-arrow {
      display: none;
    }
    .booking-night-count {
      grid-column: 1 / -1;
      margin-top: 0;
    }
    .booking-calendar-months {
      grid-template-columns: 1fr;
    }
    .booking-calendar-month.secondary {
      display: none;
    }
    .booking-calendar-legend time {
      width: 100%;
      margin-left: 0;
    }
  }

  @media (max-width: 28rem) {
    .booking-date-inputs {
      grid-template-columns: 1fr;
    }
    .booking-calendar-frame {
      grid-template-columns: 2.4rem minmax(0, 1fr) 2.4rem;
      gap: 0.35rem;
    }
    .booking-calendar-navigation button {
      width: 2.4rem;
      height: 2.4rem;
      z-index: 2;
    }
    .booking-calendar-months {
      grid-column: 1 / -1;
    }
    .booking-calendar-month h3 {
      padding-inline: 3rem;
    }
    .booking-day-rate {
      font-size: 0.56rem;
      letter-spacing: -0.015em;
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .booking-date-mode button,
    td button {
      transition:
        background-color 120ms ease,
        border-color 120ms ease,
        color 120ms ease;
    }
  }
</style>
