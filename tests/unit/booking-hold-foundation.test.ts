import { describe, expect, it } from 'vitest';
import { getTableConfig } from 'drizzle-orm/mysql-core';
import { bookingCmsModule } from '@carlinacms/module-booking/definition';
import {
  bookingHolds,
  bookingQuotes,
  bookingReservations
} from '@carlinacms/module-booking/server/db-schema';

describe('Booking hold and reservation foundation', () => {
  it('declares explicit immutable linkage, lifecycle indexes, and checks', () => {
    const quote = getTableConfig(bookingQuotes);
    const hold = getTableConfig(bookingHolds);
    const reservation = getTableConfig(bookingReservations);
    expect(quote.indexes.map((item) => item.config.name)).toContain(
      'booking_quotes_resource_id_hash_dates_unique'
    );
    expect(hold.foreignKeys.map((item) => item.getName())).toEqual([
      'booking_holds_resource_fk',
      'booking_holds_quote_fk'
    ]);
    expect(hold.indexes.map((item) => item.config.name)).toEqual([
      'booking_holds_quote_unique',
      'booking_holds_resource_id_quote_hash_dates_unique',
      'booking_holds_resource_id_id_quote_hash_unique',
      'booking_holds_resource_state_dates_idx',
      'booking_holds_resource_state_expiry_idx'
    ]);
    expect(hold.checks.map((item) => item.name)).toEqual([
      'booking_holds_hash_ck',
      'booking_holds_dates_ck',
      'booking_holds_state_ck',
      'booking_holds_lifecycle_ck',
      'booking_holds_timestamp_domain_ck',
      'booking_holds_timestamp_order_ck',
      'booking_holds_lock_ck'
    ]);
    expect(reservation.foreignKeys.map((item) => item.getName())).toEqual([
      'booking_reservations_hold_fk',
      'booking_reservations_payment_hold_fk',
      'booking_reservations_intake_evidence_fk'
    ]);
    expect(reservation.indexes.map((item) => item.config.name)).toEqual([
      'booking_reservations_hold_unique',
      'booking_reservations_payment_hold_unique',
      'booking_reservations_payment_hold_fk_idx',
      'booking_reservations_intake_unique',
      'booking_reservations_intake_evidence_idx',
      'booking_reservations_resource_state_dates_idx',
      'booking_reservations_quote_idx',
      'booking_reservations_created_id_idx',
      'booking_reservations_resource_created_id_idx'
    ]);
    expect(reservation.checks.map((item) => item.name)).toEqual([
      'booking_reservations_hash_ck',
      'booking_reservations_intake_shape_ck',
      'booking_reservations_dates_ck',
      'booking_reservations_state_ck',
      'booking_reservations_timestamp_domain_ck',
      'booking_reservations_timestamp_order_ck',
      'booking_reservations_lock_ck',
      'booking_reservations_checked_in_domain_ck',
      'booking_reservations_completed_domain_ck',
      'booking_reservations_cancelled_domain_ck',
      'booking_reservations_lifecycle_ck'
    ]);
  });

  it('keeps hold and reservation operations private and idempotent', () => {
    const operations = bookingCmsModule.operations.filter(
      (operation) =>
        operation.id.startsWith('booking.hold.') ||
        operation.id.startsWith('booking.reservation.')
    );
    expect(operations).toHaveLength(16);
    expect(
      operations.every((operation) => {
        const policy = operation.policy;
        const adapters =
          'adapters' in operation ? operation.adapters : undefined;
        return (
          policy?.audiences.length === 2 &&
          policy.audiences[0] === 'staff' &&
          policy.audiences[1] === 'api' &&
          'role' in policy &&
          policy.role === 'admin' &&
          policy.scopes.length === 1 &&
          policy.scopes[0] ===
            (operation.kind === 'command'
              ? policy.attestation === 'operator'
                ? 'booking:attest'
                : 'booking:write'
              : 'booking:read') &&
          policy.automation ===
            (operation.kind === 'command' ? 'human-confirmed' : 'automatic') &&
          policy.idempotency ===
            (operation.kind === 'command' ? 'required' : 'none') &&
          !('rest' in (adapters ?? {})) &&
          adapters?.mcp?.name === operation.id.replace(/[.-]/gu, '_')
        );
      })
    ).toBe(true);
    expect(
      operations
        .filter((operation) => operation.kind === 'command')
        .every(
          (operation) =>
            operation.policy?.audit?.entityType ===
            (operation.id === 'booking.reservation.cancellation.request'
              ? 'booking_cancellation_request'
              : operation.id === 'booking.reservation.price.adjust'
                ? 'booking_reservation_adjustment'
                : operation.id.startsWith('booking.reservation.')
                  ? 'booking_reservation'
                  : 'booking_hold')
        )
    ).toBe(true);
  });
});
