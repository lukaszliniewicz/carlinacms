import { and, asc, desc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import type {
  BookingNormalizedPricingFacts,
  BookingPricingPlanDetail,
  BookingPricingPlanSummary,
  BookingQuery,
  BookingQuoteDetail,
  BookingQuoteSummary,
  BookingReservationPolicyDetail,
  BookingReservationPolicySummary,
  BookingReservationIntakeDetail,
  BookingRepository
} from '../contracts';
import type { BookingDatabase } from '../database';
import {
  bookingAvailabilityBlocks,
  bookingHolds,
  bookingPricingPlans,
  bookingPricingRules,
  bookingQuotes,
  bookingReservationIntakes,
  bookingReservationPolicies,
  bookingReservations,
  bookingResources
} from '../db-schema';
import { BOOKING_QUOTE_SNAPSHOT_MAX_BYTES } from '../quote-snapshot';
import type {
  BookingHoldDetail,
  BookingHoldSummary,
  BookingReservationDetail,
  BookingReservationSummary
} from '../../types';
import {
  evaluateBookingPricing,
  type BookingPricingRequest,
  type BookingPricingResult
} from '../../pricing';
import {
  block,
  evaluatorPlan,
  pricingDetail,
  pricingPlanSummary,
  reservationPolicyDetail,
  reservationPolicySummary,
  resource
} from './catalog-projections';
import { bookingDatabaseNow } from './database-time';
import {
  holdDetail,
  holdSummary,
  reservationDetail,
  reservationIntakeDetail,
  reservationSummary
} from './reservation-projections';
import { quoteDetail, quoteSummary } from './quote-projections';

type BookingReadRepository = Pick<
  BookingRepository,
  | 'listResources'
  | 'readResource'
  | 'listBlocks'
  | 'listPricingPlans'
  | 'readPricingPlan'
  | 'listReservationPolicies'
  | 'readReservationPolicy'
  | 'listQuotes'
  | 'readQuote'
  | 'listHolds'
  | 'readHold'
  | 'listReservations'
  | 'readReservation'
  | 'readReservationIntake'
  | 'previewPricingPlan'
>;

export function createBookingReadRepository(
  database: BookingDatabase
): BookingReadRepository {
  return {
    async listResources(limit) {
      const rows = await database
        .select()
        .from(bookingResources)
        .orderBy(
          asc(bookingResources.state),
          asc(bookingResources.code),
          asc(bookingResources.id)
        )
        .limit(limit);
      return rows.map(resource);
    },
    async readResource(id) {
      const rows = await database
        .select()
        .from(bookingResources)
        .where(eq(bookingResources.id, id))
        .limit(1);
      return rows[0] ? resource(rows[0]) : null;
    },
    async listBlocks(resourceId, limit) {
      const resourceRow = await database
        .select({ id: bookingResources.id })
        .from(bookingResources)
        .where(eq(bookingResources.id, resourceId))
        .limit(1);
      if (!resourceRow[0]) {
        return null;
      }
      const rows = await database
        .select()
        .from(bookingAvailabilityBlocks)
        .where(eq(bookingAvailabilityBlocks.resourceId, resourceId))
        .orderBy(
          desc(bookingAvailabilityBlocks.startDate),
          desc(bookingAvailabilityBlocks.createdAt),
          desc(bookingAvailabilityBlocks.id)
        )
        .limit(limit);
      return rows.map(block);
    },
    async listPricingPlans(
      resourceId,
      limit
    ): Promise<BookingQuery<readonly BookingPricingPlanSummary[]>> {
      if (resourceId !== undefined) {
        const resourceRow = await database
          .select({ id: bookingResources.id })
          .from(bookingResources)
          .where(eq(bookingResources.id, resourceId))
          .limit(1);
        if (!resourceRow[0]) return { kind: 'not-found' };
      }
      const rows =
        resourceId === undefined
          ? await database
              .select()
              .from(bookingPricingPlans)
              .orderBy(
                asc(bookingPricingPlans.state),
                desc(bookingPricingPlans.updatedAt),
                asc(bookingPricingPlans.id)
              )
              .limit(limit)
          : await database
              .select()
              .from(bookingPricingPlans)
              .where(eq(bookingPricingPlans.resourceId, resourceId))
              .orderBy(
                asc(bookingPricingPlans.state),
                desc(bookingPricingPlans.updatedAt),
                asc(bookingPricingPlans.id)
              )
              .limit(limit);
      return { kind: 'ok', value: rows.map(pricingPlanSummary) };
    },
    async readPricingPlan(
      planId
    ): Promise<BookingQuery<BookingPricingPlanDetail>> {
      return database.transaction(
        async (tx) => {
          const rows = await tx
            .select()
            .from(bookingPricingPlans)
            .where(eq(bookingPricingPlans.id, planId))
            .limit(1);
          if (!rows[0]) return { kind: 'not-found' };
          const ruleRows = await tx
            .select()
            .from(bookingPricingRules)
            .where(eq(bookingPricingRules.planId, planId))
            .orderBy(
              asc(bookingPricingRules.priority),
              asc(bookingPricingRules.id)
            );
          return { kind: 'ok', value: pricingDetail(rows[0], ruleRows) };
        },
        { isolationLevel: 'repeatable read', withConsistentSnapshot: true }
      );
    },
    async listReservationPolicies(
      resourceId,
      limit
    ): Promise<BookingQuery<readonly BookingReservationPolicySummary[]>> {
      if (resourceId !== undefined) {
        const resourceRow = await database
          .select({ id: bookingResources.id })
          .from(bookingResources)
          .where(eq(bookingResources.id, resourceId))
          .limit(1);
        if (!resourceRow[0]) return { kind: 'not-found' };
      }
      const rows =
        resourceId === undefined
          ? await database
              .select()
              .from(bookingReservationPolicies)
              .orderBy(
                asc(bookingReservationPolicies.state),
                desc(bookingReservationPolicies.updatedAt),
                asc(bookingReservationPolicies.id)
              )
              .limit(limit)
          : await database
              .select()
              .from(bookingReservationPolicies)
              .where(eq(bookingReservationPolicies.resourceId, resourceId))
              .orderBy(
                asc(bookingReservationPolicies.state),
                desc(bookingReservationPolicies.updatedAt),
                asc(bookingReservationPolicies.id)
              )
              .limit(limit);
      return { kind: 'ok', value: rows.map(reservationPolicySummary) };
    },
    async readReservationPolicy(
      policyId
    ): Promise<BookingQuery<BookingReservationPolicyDetail>> {
      return database.transaction(
        async (tx) => {
          const rows = await tx
            .select()
            .from(bookingReservationPolicies)
            .where(eq(bookingReservationPolicies.id, policyId))
            .limit(1);
          if (!rows[0]) return { kind: 'not-found' };
          try {
            return { kind: 'ok', value: reservationPolicyDetail(rows[0]) };
          } catch {
            return { kind: 'unavailable' };
          }
        },
        { isolationLevel: 'repeatable read', withConsistentSnapshot: true }
      );
    },
    async listQuotes(
      limit
    ): Promise<BookingQuery<readonly BookingQuoteSummary[]>> {
      return database.transaction(
        async (tx) => {
          const now = await bookingDatabaseNow(tx);
          const probes = await tx
            .select({ id: bookingQuotes.id })
            .from(bookingQuotes)
            .orderBy(desc(bookingQuotes.issuedAt), desc(bookingQuotes.id))
            .limit(limit);
          const byteProbes = await tx
            .select({
              id: bookingQuotes.id,
              snapshotBytes: sql<number>`OCTET_LENGTH(CAST(${bookingQuotes.snapshot} AS CHAR CHARACTER SET utf8mb4))`
            })
            .from(bookingQuotes)
            .where(
              inArray(
                bookingQuotes.id,
                probes.map((row) => row.id)
              )
            );
          if (
            byteProbes.length !== probes.length ||
            byteProbes.some((row) => {
              const bytes = Number(row.snapshotBytes);
              return (
                !Number.isSafeInteger(bytes) ||
                bytes < 1 ||
                bytes > BOOKING_QUOTE_SNAPSHOT_MAX_BYTES
              );
            })
          )
            return { kind: 'unavailable' };
          const rows = await Promise.all(
            probes.map(
              async (probe) =>
                (
                  await tx
                    .select()
                    .from(bookingQuotes)
                    .where(eq(bookingQuotes.id, probe.id))
                    .limit(1)
                )[0]
            )
          );
          if (rows.some((row) => !row)) return { kind: 'unavailable' };
          try {
            return {
              kind: 'ok',
              value: Object.freeze(
                rows.map((row) => {
                  if (!row) throw new Error('quote disappeared during read');
                  quoteDetail(row, now);
                  return quoteSummary(row, now);
                })
              )
            };
          } catch {
            return { kind: 'unavailable' };
          }
        },
        { isolationLevel: 'repeatable read', withConsistentSnapshot: true }
      );
    },
    async readQuote(quoteId): Promise<BookingQuery<BookingQuoteDetail>> {
      return database.transaction(
        async (tx) => {
          const now = await bookingDatabaseNow(tx);
          const probes = await tx
            .select({
              id: bookingQuotes.id,
              snapshotBytes: sql<number>`OCTET_LENGTH(CAST(${bookingQuotes.snapshot} AS CHAR CHARACTER SET utf8mb4))`
            })
            .from(bookingQuotes)
            .where(eq(bookingQuotes.id, quoteId))
            .limit(1);
          if (!probes[0]) return { kind: 'not-found' };
          const snapshotBytes = Number(probes[0].snapshotBytes);
          if (
            !Number.isSafeInteger(snapshotBytes) ||
            snapshotBytes < 1 ||
            snapshotBytes > BOOKING_QUOTE_SNAPSHOT_MAX_BYTES
          ) {
            return { kind: 'unavailable' };
          }
          const rows = await tx
            .select()
            .from(bookingQuotes)
            .where(eq(bookingQuotes.id, quoteId))
            .limit(1);
          if (!rows[0]) return { kind: 'unavailable' };
          try {
            return { kind: 'ok', value: quoteDetail(rows[0], now) };
          } catch {
            return { kind: 'unavailable' };
          }
        },
        { isolationLevel: 'repeatable read', withConsistentSnapshot: true }
      );
    },
    async listHolds(
      resourceId,
      limit
    ): Promise<BookingQuery<readonly BookingHoldSummary[]>> {
      return database.transaction(
        async (tx) => {
          if (resourceId !== undefined) {
            const resourceRow = await tx
              .select({ id: bookingResources.id })
              .from(bookingResources)
              .where(eq(bookingResources.id, resourceId))
              .limit(1);
            if (!resourceRow[0]) return { kind: 'not-found' };
          }
          const now = await bookingDatabaseNow(tx);
          const rows =
            resourceId === undefined
              ? await tx
                  .select()
                  .from(bookingHolds)
                  .orderBy(desc(bookingHolds.createdAt), desc(bookingHolds.id))
                  .limit(limit)
              : await tx
                  .select()
                  .from(bookingHolds)
                  .where(eq(bookingHolds.resourceId, resourceId))
                  .orderBy(desc(bookingHolds.createdAt), desc(bookingHolds.id))
                  .limit(limit);
          try {
            return {
              kind: 'ok',
              value: Object.freeze(rows.map((row) => holdSummary(row, now)))
            };
          } catch {
            return { kind: 'unavailable' };
          }
        },
        { isolationLevel: 'repeatable read', withConsistentSnapshot: true }
      );
    },
    async readHold(holdId): Promise<BookingQuery<BookingHoldDetail>> {
      return database.transaction(
        async (tx) => {
          const now = await bookingDatabaseNow(tx);
          const rows = await tx
            .select()
            .from(bookingHolds)
            .where(eq(bookingHolds.id, holdId))
            .limit(1);
          if (!rows[0]) return { kind: 'not-found' };
          try {
            return { kind: 'ok', value: holdDetail(rows[0], now) };
          } catch {
            return { kind: 'unavailable' };
          }
        },
        { isolationLevel: 'repeatable read', withConsistentSnapshot: true }
      );
    },
    async listReservations(
      resourceId,
      limit,
      before
    ): Promise<BookingQuery<readonly BookingReservationSummary[]>> {
      return database.transaction(
        async (tx) => {
          if (resourceId !== undefined) {
            const resourceRow = await tx
              .select({ id: bookingResources.id })
              .from(bookingResources)
              .where(eq(bookingResources.id, resourceId))
              .limit(1);
            if (!resourceRow[0]) return { kind: 'not-found' };
          }
          let rawCursorCreatedAt: string | undefined;
          if (before !== undefined) {
            const cursorRows = await tx
              .select({
                createdAt: bookingReservations.createdAt,
                rawCreatedAt: sql<string>`DATE_FORMAT(${bookingReservations.createdAt}, '%Y-%m-%d %H:%i:%s.%f')`
              })
              .from(bookingReservations)
              .where(
                resourceId === undefined
                  ? eq(bookingReservations.id, before.id)
                  : and(
                      eq(bookingReservations.id, before.id),
                      eq(bookingReservations.resourceId, resourceId)
                    )
              )
              .limit(1);
            const cursorRow = cursorRows[0];
            if (!cursorRow) return { kind: 'not-found' };
            try {
              if (
                cursorRow.createdAt.toISOString() !==
                before.createdAt.toISOString()
              ) {
                return { kind: 'not-found' };
              }
            } catch {
              return { kind: 'unavailable' };
            }
            rawCursorCreatedAt = cursorRow.rawCreatedAt;
          }
          const reservationQuery = tx.select().from(bookingReservations);
          const cursorFilter =
            before === undefined
              ? undefined
              : or(
                  lt(bookingReservations.createdAt, sql`${rawCursorCreatedAt}`),
                  and(
                    eq(
                      bookingReservations.createdAt,
                      sql`${rawCursorCreatedAt}`
                    ),
                    lt(bookingReservations.id, before.id)
                  )
                );
          const filter =
            resourceId === undefined
              ? cursorFilter
              : cursorFilter === undefined
                ? eq(bookingReservations.resourceId, resourceId)
                : and(
                    eq(bookingReservations.resourceId, resourceId),
                    cursorFilter
                  );
          const filteredReservationQuery =
            filter === undefined
              ? reservationQuery
              : reservationQuery.where(filter);
          const rows = await filteredReservationQuery
            .orderBy(
              desc(bookingReservations.createdAt),
              desc(bookingReservations.id)
            )
            .limit(limit);
          try {
            return {
              kind: 'ok',
              value: Object.freeze(rows.map(reservationSummary))
            };
          } catch {
            return { kind: 'unavailable' };
          }
        },
        { isolationLevel: 'repeatable read', withConsistentSnapshot: true }
      );
    },
    async readReservation(
      reservationId
    ): Promise<BookingQuery<BookingReservationDetail>> {
      return database.transaction(
        async (tx) => {
          const rows = await tx
            .select()
            .from(bookingReservations)
            .where(eq(bookingReservations.id, reservationId))
            .limit(1);
          if (!rows[0]) return { kind: 'not-found' };
          try {
            return { kind: 'ok', value: reservationDetail(rows[0]) };
          } catch {
            return { kind: 'unavailable' };
          }
        },
        { isolationLevel: 'repeatable read', withConsistentSnapshot: true }
      );
    },
    async readReservationIntake(
      intakeId
    ): Promise<BookingQuery<BookingReservationIntakeDetail>> {
      return database.transaction(
        async (tx) => {
          const rows = await tx
            .select()
            .from(bookingReservationIntakes)
            .where(eq(bookingReservationIntakes.id, intakeId))
            .limit(1);
          if (!rows[0]) return { kind: 'not-found' };
          try {
            return { kind: 'ok', value: reservationIntakeDetail(rows[0]) };
          } catch {
            return { kind: 'unavailable' };
          }
        },
        { isolationLevel: 'repeatable read', withConsistentSnapshot: true }
      );
    },
    async previewPricingPlan(
      planId,
      facts: BookingNormalizedPricingFacts
    ): Promise<BookingQuery<BookingPricingResult>> {
      return database.transaction(
        async (tx) => {
          const rows = await tx
            .select()
            .from(bookingPricingPlans)
            .where(eq(bookingPricingPlans.id, planId))
            .limit(1);
          if (!rows[0]) return { kind: 'not-found' };
          const resourceRows = await tx
            .select()
            .from(bookingResources)
            .where(eq(bookingResources.id, rows[0].resourceId))
            .limit(1);
          if (!resourceRows[0]) return { kind: 'not-found' };
          const ruleRows = await tx
            .select()
            .from(bookingPricingRules)
            .where(eq(bookingPricingRules.planId, planId))
            .orderBy(
              asc(bookingPricingRules.priority),
              asc(bookingPricingRules.id)
            );
          const detail = pricingDetail(rows[0], ruleRows);
          const request: BookingPricingRequest = {
            resourceId: rows[0].resourceId,
            timezone: resourceRows[0].timezone,
            currency: rows[0].currency,
            ...facts
          };
          return {
            kind: 'ok',
            value: evaluateBookingPricing(evaluatorPlan(detail), request)
          };
        },
        { isolationLevel: 'repeatable read', withConsistentSnapshot: true }
      );
    }
  };
}
