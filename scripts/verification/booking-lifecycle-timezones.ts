export interface BookingLifecycleTimezones {
  readonly bookedTimezone: string;
  readonly alternateTimezone: string;
}

type CivilDateAt = (instant: Date, timeZone: string) => string;

const candidatePairs = [
  ['Pacific/Kiritimati', 'Pacific/Pago_Pago'],
  ['Pacific/Pago_Pago', 'Pacific/Kiritimati']
] as const;

export function selectBookingLifecycleTimezones(
  instant: Date,
  civilDateAt: CivilDateAt
): BookingLifecycleTimezones {
  const lookahead = new Date(instant.getTime() + 15 * 60_000);

  for (const [bookedTimezone, alternateTimezone] of candidatePairs) {
    const bookedDate = civilDateAt(instant, bookedTimezone);
    const bookedLookaheadDate = civilDateAt(lookahead, bookedTimezone);

    if (bookedDate !== bookedLookaheadDate) continue;

    const alternateDate = civilDateAt(instant, alternateTimezone);
    const alternateLookaheadDate = civilDateAt(lookahead, alternateTimezone);

    if (
      alternateDate !== bookedDate &&
      alternateLookaheadDate !== bookedLookaheadDate
    ) {
      return { bookedTimezone, alternateTimezone };
    }
  }

  throw new Error(
    'Booking lifecycle fixture could not select distinct stable timezones.'
  );
}
