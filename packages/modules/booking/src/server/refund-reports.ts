/** How often staff were told that a refund failed, and that it was found. */
export interface BookingRefundReports {
  readonly failed: number;
  readonly found: number;
}

const NONE: BookingRefundReports = { failed: 0, found: 0 };

export interface BookingRefundReport {
  readonly outcome: 'refund-failed' | 'refund-found';
  /** Above 1 when it is not the refund's first one of its kind. */
  readonly occurrence: number;
  /** Recorded for the sake of the next one, which is the news. */
  readonly superseded?: true;
}

/**
 * What has yet to be reported about a refund. One that failed can be found
 * after all, and can then fail at the bank, so the counts decide.
 */
export function outstandingBookingRefundReports(
  { failed, found }: BookingRefundReports = NONE,
  refund: { readonly failed: boolean; readonly attestedAbsentBefore: boolean }
): readonly BookingRefundReport[] {
  if (refund.failed)
    return failed > found
      ? []
      : [{ outcome: 'refund-failed', occurrence: failed + 1 }];
  if (failed > found)
    return [{ outcome: 'refund-found', occurrence: found + 1 }];
  // Staff gave it up, and it was found before anybody had recorded that.
  return refund.attestedAbsentBefore && found === 0
    ? [
        { outcome: 'refund-failed', occurrence: 1, superseded: true },
        { outcome: 'refund-found', occurrence: 1 }
      ]
    : [];
}

/** Whether an email about a refund is still the latest news about it. */
export function isLatestBookingRefundReport(
  { failed, found }: BookingRefundReports = NONE,
  about: 'failure' | 'found',
  occurrence: number
): boolean {
  return about === 'failure'
    ? failed === occurrence && failed > found
    : found === occurrence && failed === found;
}
