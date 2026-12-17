/**
 * Mock factories shared by the recipe route tests. `vi.mock` is hoisted per
 * file, so each test file still lists the specifiers it needs, and loads the
 * factory from here inside its callback:
 *
 *   vi.mock(SITE.composition, () => import('../support/recipe-routes/site'));
 *   vi.mock('@carlinacms/sveltekit/server/operations/public-protocol-infrastructure',
 *     async (original) => (await import('../support/recipe-routes/mocks')).infrastructure(original));
 *
 * The site seams resolve to the starter template's files (see
 * `overlay-resolver.ts`), so test files mock them by these relative paths.
 */

type ImportOriginal = <T = unknown>() => Promise<T>;

/** Partial mock: the real module with in-memory guard ports. */
export async function infrastructure(importOriginal: ImportOriginal) {
  const actual =
    await importOriginal<
      typeof import('@carlinacms/sveltekit/server/operations/public-protocol-infrastructure')
    >();
  const { createInMemoryGuardPorts } = await import('./guard-ports');
  return {
    ...actual,
    createDatabaseBackedPublicProtocolGuardPorts: (
      options: Parameters<
        typeof actual.createDatabaseBackedPublicProtocolGuardPorts
      >[0]
    ) =>
      createInMemoryGuardPorts(
        actual.createDatabaseBackedPublicProtocolGuardPorts,
        options
      )
  };
}

/** Partial mock: the real locale module with the harness's installed locales. */
export async function locale(importOriginal: ImportOriginal) {
  const { getSiteLocale, getSiteLocales } = await import('./site');
  return {
    ...(await importOriginal<object>()),
    getSiteLocale,
    getSiteLocales
  };
}

/** Booking's public availability read, which would query the database. */
export async function availability(importOriginal: ImportOriginal) {
  const { createBookingPublicAvailabilityPageService } = await import('./site');
  return {
    ...(await importOriginal<object>()),
    createBookingPublicAvailabilityPageService
  };
}

/**
 * Booking brands its transient causes in a private WeakSet, so a test cannot
 * mint one. These wrappers keep the real predicates and also accept the
 * harness's `BOOKING_TRANSIENT` sentinel; everything else stays real.
 */
export async function reservationCoordinator(importOriginal: ImportOriginal) {
  const actual =
    await importOriginal<
      typeof import('@carlinacms/module-booking/server/public-reservation-coordinator')
    >();
  const { BOOKING_TRANSIENT } = await import('./transient');
  return {
    ...actual,
    isBookingPublicReservationTransientFailure: (cause: unknown) =>
      cause === BOOKING_TRANSIENT ||
      actual.isBookingPublicReservationTransientFailure(cause)
  };
}

export async function paymentCoordinator(importOriginal: ImportOriginal) {
  const actual =
    await importOriginal<
      typeof import('@carlinacms/module-booking/server/public-payment-coordinator')
    >();
  const { BOOKING_TRANSIENT } = await import('./transient');
  return {
    ...actual,
    isBookingPublicPaymentTransientFailure: (cause: unknown) =>
      cause === BOOKING_TRANSIENT ||
      actual.isBookingPublicPaymentTransientFailure(cause)
  };
}
