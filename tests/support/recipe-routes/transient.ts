/**
 * Stands in for Booking's branded transient cause: a handler throws it and
 * the wrapped predicates in `mocks.ts` classify it as transient.
 */
export const BOOKING_TRANSIENT: object = Object.freeze(Object.create(null));
