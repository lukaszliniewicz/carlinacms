/** Reject no match and ambiguity instead of picking a browser-visible locale. */
export function uniqueBookingPaymentReturnLocale(
  resolutions: readonly Readonly<{
    locale: string;
    resolution: unknown | null;
  }>[]
): string | undefined {
  const matches = resolutions.filter((item) => item.resolution !== null);
  return matches.length === 1 ? matches[0]!.locale : undefined;
}
