import { and, asc, desc, eq, gt, gte, isNull, lte, or } from 'drizzle-orm';
import { durableOutboxJobs } from '@carlinacms/sveltekit/server/db/schema/core';
import {
  bookingCancellationRequests,
  bookingPaymentScheduleItems,
  bookingQuotes,
  bookingReservationIntakes,
  bookingReservations,
  bookingResources,
  bookingScheduledMailDispatches
} from './db-schema';
import type { BookingDatabase } from './database';
import {
  normalizeBookingCommunicationDispatchConfiguration,
  resolveBookingCommunicationLocale,
  type BookingCommunicationDispatchConfiguration
} from './communication-dispatch';
import { rehydratePaymentScheduleEvidence } from './repository-internals/payment-schedule-evidence';
import {
  addBookingCivilDays,
  resolveBookingCivilInstant,
  validBookingCivilDate
} from './booking-civil-time';
import {
  scheduledArrivalCommunicationVariables,
  scheduledPaymentCommunicationVariables
} from './scheduled-communication-presentation';
import type {
  BookingArrivalCommunicationPolicy,
  BookingPaymentCommunicationConfiguration
} from './scheduled-communication-contracts';
import {
  validateBookingArrivalCommunicationPolicy,
  validateBookingPaymentCommunicationPolicy,
  record,
  integer
} from './scheduled-communication-policy';
import {
  BookingScheduledSourceInvalidError,
  databaseNow,
  quoteSnapshot,
  guestSnapshot,
  type ScheduledTx,
  type Resource,
  type Intake,
  type Hold,
  type Schedule
} from './scheduled-communication-source';
import { persistSnapshot, later } from './scheduled-communication-dispatch';

export {
  validateBookingArrivalCommunicationPolicy,
  validateBookingPaymentCommunicationPolicy
} from './scheduled-communication-policy';
export { lockScheduledCommunicationEligibility } from './scheduled-communication-eligibility';

const DAY = 86_400_000;

export interface BookingArrivalCommunicationCursor {
  readonly arrival: string;
  readonly reservationId: string;
}
function validArrivalCursor(
  value: unknown
): value is BookingArrivalCommunicationCursor {
  return (
    record(value, ['arrival', 'reservationId']) &&
    validBookingCivilDate(value.arrival) &&
    typeof value.reservationId === 'string' &&
    value.reservationId.length >= 1 &&
    value.reservationId.length <= 36 &&
    value.reservationId.trim() === value.reservationId &&
    Array.from(value.reservationId).every((character) => {
      const code = character.codePointAt(0)!;
      return code >= 32 && code !== 127;
    })
  );
}

/** Called only from the first successful required bank-transfer obligation bind. */
export async function persistScheduledPaymentNotices(
  tx: ScheduledTx,
  input: {
    readonly resource: Resource;
    readonly intake: Intake;
    readonly hold: Hold;
    readonly schedule: Schedule;
    readonly boundItemId: string;
    readonly now: Date;
    readonly configuration: BookingPaymentCommunicationConfiguration;
  }
): Promise<void> {
  const { resource, intake, hold, schedule, now } = input;
  const items = await tx
    .select()
    .from(bookingPaymentScheduleItems)
    .where(eq(bookingPaymentScheduleItems.scheduleId, schedule.id))
    .orderBy(
      asc(bookingPaymentScheduleItems.position),
      asc(bookingPaymentScheduleItems.id)
    )
    .for('update');
  const snapshot = rehydratePaymentScheduleEvidence(schedule, items);
  if (
    !snapshot ||
    snapshot.snapshotVersion !== 'booking-payment-schedule-v2' ||
    snapshot.collection.method !== 'bank-transfer' ||
    resource.state !== 'active' ||
    intake.privacyState !== 'active' ||
    intake.state !== 'prepared' ||
    !['pending-binding', 'collectable', 'expired'].includes(schedule.state) ||
    (hold.state !== 'active' && hold.state !== 'expired')
  )
    return;
  const first = items.find((item) => item.requiredToConfirm);
  if (
    !first ||
    first.id !== input.boundItemId ||
    (first.state !== 'bound' && first.state !== 'bound-expired') ||
    first.settledAmountMinor !== 0 ||
    first.obligationId === null ||
    schedule.resourceId !== resource.id ||
    schedule.intakeId !== intake.id ||
    schedule.paymentHoldId !== hold.id ||
    schedule.quoteSnapshotHash !== intake.quoteSnapshotHash ||
    hold.quoteSnapshotHash !== schedule.quoteSnapshotHash
  )
    return;
  const policyResult = await input.configuration.resolvePolicy({
    collection: snapshot.collection,
    obligationId: first.obligationId,
    scheduleId: schedule.id,
    itemId: first.id
  });
  if (policyResult === null) return;
  const policy = validateBookingPaymentCommunicationPolicy(policyResult);
  const quote = (
    await tx
      .select()
      .from(bookingQuotes)
      .where(eq(bookingQuotes.id, schedule.quoteId))
      .limit(1)
  )[0];
  if (
    !quote ||
    quote.snapshotHash !== schedule.quoteSnapshotHash ||
    quote.resourceId !== resource.id ||
    quote.arrival !== schedule.arrival ||
    quote.departure !== schedule.departure
  )
    throw new Error('Booking scheduled quote source is invalid.');
  const source = quoteSnapshot(quote);
  const guest = await guestSnapshot(tx, intake);
  const config = normalizeBookingCommunicationDispatchConfiguration(
    input.configuration.communication
  )!;
  const guestLocale = resolveBookingCommunicationLocale(guest.preferredLocale);
  const common = {
    arrival: intake.arrival,
    departure: intake.departure,
    resourceName: source.resource.label,
    guest,
    amountMinor: first.amountMinor,
    currency: schedule.currency,
    deadline: hold.expiresAt,
    timezone: source.resource.timezone,
    policy
  };
  const guestAt = later(
    now,
    new Date(hold.expiresAt.getTime() - policy.reminderLeadSeconds * 1000)
  );
  const ownerAt = later(
    now,
    new Date(hold.expiresAt.getTime() + policy.overdueDelaySeconds * 1000)
  );
  if (
    hold.state === 'active' &&
    hold.expiresAt > now &&
    first.state === 'bound'
  )
    await persistSnapshot(tx, {
      basis: 'payment',
      topic: 'payment-reminder',
      resource,
      intake,
      reservationId: null,
      scheduleId: schedule.id,
      itemId: first.id,
      holdId: hold.id,
      sourceHash: schedule.snapshotHash,
      policyVersion: policy.policyVersion,
      policyHash: policy.policyHash,
      recipientKind: 'guest',
      recipient: guest.email,
      locale: guestLocale,
      variables: scheduledPaymentCommunicationVariables(
        common,
        guestLocale,
        false
      ),
      templateVersion: 3,
      now,
      availableAt: guestAt,
      eligibleUntil: hold.expiresAt,
      configuration: config
    });
  await persistSnapshot(tx, {
    basis: 'payment',
    topic: 'payment-overdue-internal-notification',
    resource,
    intake,
    reservationId: null,
    scheduleId: schedule.id,
    itemId: first.id,
    holdId: hold.id,
    sourceHash: schedule.snapshotHash,
    policyVersion: policy.policyVersion,
    policyHash: policy.policyHash,
    recipientKind: 'internal',
    recipient: config.internalRecipient,
    locale: config.internalLocale,
    variables: scheduledPaymentCommunicationVariables(
      common,
      config.internalLocale,
      true
    ),
    templateVersion: 3,
    now,
    availableAt: ownerAt,
    eligibleUntil: new Date(hold.expiresAt.getTime() + 7 * DAY),
    configuration: config
  });
}

export function createBookingScheduledCommunicationRepository(
  database: BookingDatabase
) {
  return {
    async materializeArrivalNotices(input: {
      readonly policy: BookingArrivalCommunicationPolicy;
      readonly communication: BookingCommunicationDispatchConfiguration;
      readonly limit?: number;
      readonly cursor?: BookingArrivalCommunicationCursor;
    }): Promise<{
      created: number;
      examined: number;
      saturated: boolean;
      nextCursor: BookingArrivalCommunicationCursor | null;
    }> {
      const policy = validateBookingArrivalCommunicationPolicy(input.policy);
      const configuration = normalizeBookingCommunicationDispatchConfiguration(
        input.communication
      )!;
      const limit = input.limit ?? 100;
      if (!integer(limit, 1, 500))
        throw new TypeError('Booking scheduled candidate limit is invalid.');
      if (input.cursor !== undefined && !validArrivalCursor(input.cursor))
        throw new TypeError('Booking scheduled candidate cursor is invalid.');
      const cursor =
        input.cursor === undefined
          ? undefined
          : Object.freeze({
              arrival: input.cursor.arrival,
              reservationId: input.cursor.reservationId
            });
      return database.transaction(async (tx) => {
        const now = await databaseNow(tx);
        const firstDate = addBookingCivilDays(
          now.toISOString().slice(0, 10),
          -1
        );
        const lastDate = addBookingCivilDays(
          now.toISOString().slice(0, 10),
          policy.leadDays + 1
        );
        const candidates = await tx
          .select({
            id: bookingReservations.id,
            arrival: bookingReservations.arrival
          })
          .from(bookingReservations)
          .leftJoin(
            bookingScheduledMailDispatches,
            and(
              eq(
                bookingScheduledMailDispatches.reservationId,
                bookingReservations.id
              ),
              eq(bookingScheduledMailDispatches.topic, 'arrival-instructions')
            )
          )
          .where(
            and(
              eq(bookingReservations.state, 'confirmed'),
              gte(bookingReservations.arrival, firstDate),
              lte(bookingReservations.arrival, lastDate),
              isNull(bookingScheduledMailDispatches.id),
              cursor === undefined
                ? undefined
                : or(
                    gt(bookingReservations.arrival, cursor.arrival),
                    and(
                      eq(bookingReservations.arrival, cursor.arrival),
                      gt(bookingReservations.id, cursor.reservationId)
                    )
                  )
            )
          )
          .orderBy(
            asc(bookingReservations.arrival),
            asc(bookingReservations.id)
          )
          .limit(limit);
        let created = 0;
        for (const candidate of candidates) {
          const reservationProbe = (
            await tx
              .select()
              .from(bookingReservations)
              .where(eq(bookingReservations.id, candidate.id))
              .limit(1)
          )[0];
          if (!reservationProbe) continue;
          const resource = (
            await tx
              .select()
              .from(bookingResources)
              .where(eq(bookingResources.id, reservationProbe.resourceId))
              .limit(1)
              .for('update')
          )[0];
          if (!resource) continue;
          const intake = reservationProbe.intakeId
            ? (
                await tx
                  .select()
                  .from(bookingReservationIntakes)
                  .where(
                    eq(bookingReservationIntakes.id, reservationProbe.intakeId)
                  )
                  .limit(1)
                  .for('update')
              )[0]
            : undefined;
          const reservation = (
            await tx
              .select()
              .from(bookingReservations)
              .where(eq(bookingReservations.id, candidate.id))
              .limit(1)
              .for('update')
          )[0];
          if (
            !intake ||
            !reservation ||
            resource.state !== 'active' ||
            intake.privacyState !== 'active' ||
            reservation.state !== 'confirmed' ||
            reservation.intakeId !== intake.id ||
            reservation.resourceId !== resource.id ||
            intake.resourceId !== resource.id ||
            reservation.quoteSnapshotHash !== intake.quoteSnapshotHash ||
            reservation.arrival !== intake.arrival ||
            reservation.departure !== intake.departure
          )
            continue;
          const cancellation = (
            await tx
              .select({ id: bookingCancellationRequests.id })
              .from(bookingCancellationRequests)
              .where(
                eq(bookingCancellationRequests.reservationId, reservation.id)
              )
              .limit(1)
              .for('update')
          )[0];
          if (cancellation) continue;
          const existing = (
            await tx
              .select({ id: bookingScheduledMailDispatches.id })
              .from(bookingScheduledMailDispatches)
              .where(
                and(
                  eq(
                    bookingScheduledMailDispatches.reservationId,
                    reservation.id
                  ),
                  eq(
                    bookingScheduledMailDispatches.topic,
                    'arrival-instructions'
                  )
                )
              )
              .limit(1)
              .for('update')
          )[0];
          if (existing) continue;
          const quote = (
            await tx
              .select()
              .from(bookingQuotes)
              .where(eq(bookingQuotes.id, reservation.quoteId))
              .limit(1)
          )[0];
          if (
            !quote ||
            quote.snapshotHash !== reservation.quoteSnapshotHash ||
            quote.resourceId !== resource.id ||
            quote.arrival !== reservation.arrival ||
            quote.departure !== reservation.departure
          )
            continue;
          let source: ReturnType<typeof quoteSnapshot>;
          let guest: Awaited<ReturnType<typeof guestSnapshot>>;
          let target: Date;
          let checkIn: Date;
          try {
            source = quoteSnapshot(quote);
          } catch (error) {
            if (error instanceof BookingScheduledSourceInvalidError) continue;
            throw error;
          }
          try {
            guest = await guestSnapshot(tx, intake);
          } catch (error) {
            if (error instanceof BookingScheduledSourceInvalidError) continue;
            throw error;
          }
          try {
            target = resolveBookingCivilInstant(
              addBookingCivilDays(reservation.arrival, -policy.leadDays),
              policy.sendLocalTime,
              source.resource.timezone
            );
            checkIn = resolveBookingCivilInstant(
              reservation.arrival,
              policy.checkInTime,
              source.resource.timezone
            );
          } catch (error) {
            if (error instanceof TypeError) continue;
            throw error;
          }
          if (now < target || now >= checkIn) continue;
          let locale;
          try {
            locale = resolveBookingCommunicationLocale(guest.preferredLocale);
          } catch (error) {
            if (error instanceof TypeError) continue;
            throw error;
          }
          const persisted = await persistSnapshot(tx, {
            basis: 'arrival',
            topic: 'arrival-instructions',
            resource,
            intake,
            reservationId: reservation.id,
            scheduleId: null,
            itemId: null,
            holdId: null,
            sourceHash: reservation.quoteSnapshotHash,
            policyVersion: policy.policyVersion,
            policyHash: policy.policyHash,
            recipientKind: 'guest',
            recipient: guest.email,
            locale,
            variables: scheduledArrivalCommunicationVariables(
              {
                arrival: reservation.arrival,
                departure: reservation.departure,
                resourceName: source.resource.label,
                guest,
                reservationId: reservation.id,
                policy
              },
              locale
            ),
            templateVersion: 1,
            now,
            availableAt: later(now, target),
            eligibleUntil: checkIn,
            configuration
          });
          if (persisted) created++;
        }
        return {
          created,
          examined: candidates.length,
          saturated: candidates.length === limit,
          nextCursor:
            candidates.length === limit
              ? {
                  arrival: candidates[candidates.length - 1]!.arrival,
                  reservationId: candidates[candidates.length - 1]!.id
                }
              : null
        };
      });
    },
    async listStatus(
      input: {
        readonly intakeId?: string;
        readonly reservationId?: string;
        readonly limit?: number;
      } = {}
    ): Promise<
      readonly {
        id: string;
        basis: string;
        topic: string;
        dispatchState: string;
        privacyState: string;
        policyVersion: number;
        resourceId: string;
        intakeId: string;
        reservationId: string | null;
        paymentScheduleId: string | null;
        paymentScheduleItemId: string | null;
        outboxJobId: string;
        outboxStatus: string;
        outboxAttempts: number;
        outboxAvailableAt: Date;
        outboxCompletedAt: Date | null;
        availableAt: Date;
        eligibleUntil: Date;
        retentionExpiresAt: Date;
        createdAt: Date;
        sendStartedAt: Date | null;
        acceptedAt: Date | null;
        crmRecordedAt: Date | null;
        failureCode: string | null;
        sendAttemptId: string | null;
        needsReview: boolean;
      }[]
    > {
      const limit = input.limit ?? 100;
      const validFilter = (value: unknown): value is string =>
        typeof value === 'string' &&
        value.length >= 1 &&
        value.length <= 120 &&
        value.trim() === value &&
        Array.from(value).every((character) => {
          const code = character.codePointAt(0)!;
          return code >= 32 && code !== 127;
        });
      if (
        !integer(limit, 1, 500) ||
        (input.intakeId !== undefined && !validFilter(input.intakeId)) ||
        (input.reservationId !== undefined && !validFilter(input.reservationId))
      )
        throw new TypeError('Booking scheduled status query is invalid.');
      const rows = await database
        .select({
          id: bookingScheduledMailDispatches.id,
          basis: bookingScheduledMailDispatches.basis,
          topic: bookingScheduledMailDispatches.topic,
          dispatchState: bookingScheduledMailDispatches.dispatchState,
          privacyState: bookingScheduledMailDispatches.privacyState,
          policyVersion: bookingScheduledMailDispatches.policyVersion,
          resourceId: bookingScheduledMailDispatches.resourceId,
          intakeId: bookingScheduledMailDispatches.intakeId,
          reservationId: bookingScheduledMailDispatches.reservationId,
          paymentScheduleId: bookingScheduledMailDispatches.paymentScheduleId,
          paymentScheduleItemId:
            bookingScheduledMailDispatches.paymentScheduleItemId,
          outboxJobId: bookingScheduledMailDispatches.outboxJobId,
          outboxStatus: durableOutboxJobs.status,
          outboxAttempts: durableOutboxJobs.attempts,
          outboxAvailableAt: durableOutboxJobs.availableAt,
          outboxCompletedAt: durableOutboxJobs.completedAt,
          availableAt: bookingScheduledMailDispatches.availableAt,
          eligibleUntil: bookingScheduledMailDispatches.eligibleUntil,
          retentionExpiresAt: bookingScheduledMailDispatches.retentionExpiresAt,
          createdAt: bookingScheduledMailDispatches.createdAt,
          sendStartedAt: bookingScheduledMailDispatches.sendStartedAt,
          acceptedAt: bookingScheduledMailDispatches.acceptedAt,
          crmRecordedAt: bookingScheduledMailDispatches.crmRecordedAt,
          failureCode: bookingScheduledMailDispatches.failureCode,
          sendAttemptId: bookingScheduledMailDispatches.sendAttemptId
        })
        .from(bookingScheduledMailDispatches)
        .innerJoin(
          durableOutboxJobs,
          eq(durableOutboxJobs.id, bookingScheduledMailDispatches.outboxJobId)
        )
        .where(
          and(
            input.intakeId === undefined
              ? undefined
              : eq(bookingScheduledMailDispatches.intakeId, input.intakeId),
            input.reservationId === undefined
              ? undefined
              : eq(
                  bookingScheduledMailDispatches.reservationId,
                  input.reservationId
                )
          )
        )
        .orderBy(
          desc(bookingScheduledMailDispatches.createdAt),
          desc(bookingScheduledMailDispatches.id)
        )
        .limit(limit);
      return rows.map((row) => {
        if (!Number.isSafeInteger(row.outboxAttempts) || row.outboxAttempts < 0)
          throw new Error('Booking scheduled status attempts are invalid.');
        return Object.freeze({
          id: row.id,
          basis: row.basis,
          topic: row.topic,
          dispatchState: row.dispatchState,
          privacyState: row.privacyState,
          policyVersion: row.policyVersion,
          resourceId: row.resourceId,
          intakeId: row.intakeId,
          reservationId: row.reservationId,
          paymentScheduleId: row.paymentScheduleId,
          paymentScheduleItemId: row.paymentScheduleItemId,
          outboxJobId: row.outboxJobId,
          outboxStatus: row.outboxStatus,
          outboxAttempts: row.outboxAttempts,
          outboxAvailableAt: row.outboxAvailableAt,
          outboxCompletedAt: row.outboxCompletedAt,
          availableAt: row.availableAt,
          eligibleUntil: row.eligibleUntil,
          retentionExpiresAt: row.retentionExpiresAt,
          createdAt: row.createdAt,
          sendStartedAt: row.sendStartedAt,
          acceptedAt: row.acceptedAt,
          crmRecordedAt: row.crmRecordedAt,
          failureCode: row.failureCode,
          sendAttemptId: row.sendAttemptId,
          needsReview:
            row.dispatchState === 'failed' ||
            row.dispatchState === 'uncertain' ||
            (row.outboxStatus === 'dead' && row.dispatchState !== 'suppressed')
        });
      });
    }
  };
}
