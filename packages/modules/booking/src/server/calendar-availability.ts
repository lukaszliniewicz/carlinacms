import { createHash, randomUUID } from 'node:crypto';

import {
  availabilityConstraintConsumerCapability,
  availabilityPublicationSourceCapability,
  calendarChannelBounds,
  normalizeAvailabilityConstraintObservation,
  normalizeAvailabilityConstraintResult,
  normalizeAvailabilityPublicationRequest,
  normalizeAvailabilityPublicationResult,
  type AvailabilityConstraintConsumerContract,
  type AvailabilityConstraintObservation,
  type AvailabilityConstraintOutcome,
  type AvailabilityConstraintResult,
  type AvailabilityPublicationEntry,
  type AvailabilityPublicationRequest,
  type AvailabilityPublicationResult,
  type AvailabilityPublicationSourceContract
} from '@carlinacms/core/private-domain-capabilities';
import type { CapabilityProvider } from '@carlinacms/sveltekit/server/capabilities';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import { and, asc, eq, gt, inArray, lt } from 'drizzle-orm';

import type { BookingDatabase } from './database';
import {
  bookingAvailabilityBlocks,
  bookingCommandReceipts,
  bookingHolds,
  bookingPaymentHolds,
  bookingReservations,
  bookingResources
} from './db-schema';
import { retryBookingTransaction } from './repository';

const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const HASH = /^[0-9a-f]{64}$/u;
const APPLY_OPERATION_ID = 'booking.external-availability.apply' as const;
const PUBLICATION_CONTRACT = 'booking-availability-publication-v1' as const;
const BLOCKING_RESERVATION_STATES = [
  'confirmed',
  'checked-in',
  'completed'
] as const;

type BookingTransaction = Parameters<
  Parameters<BookingDatabase['transaction']>[0]
>[0];
type AvailabilityBlockRow = typeof bookingAvailabilityBlocks.$inferSelect;

export interface BookingCalendarIdFactory {
  next(): string;
}

export interface BookingExternalAvailabilityRecord {
  readonly id: string;
  readonly resourceId: string;
  readonly sourceCode: string;
  readonly sourceKey: string;
  readonly sourceRevision: number;
  readonly state: 'active' | 'cancelled';
  readonly startDate: string;
  readonly endDate: string;
  readonly observedAt: string;
  readonly evidenceHash: string;
  readonly version: number;
}

export type BookingExternalAvailabilityMutation =
  | {
      readonly kind: 'ok';
      readonly outcome: AvailabilityConstraintOutcome;
      readonly value: BookingExternalAvailabilityRecord;
    }
  | { readonly kind: 'not-found' | 'conflict' | 'unavailable' };

export interface BookingAvailabilityPublicationRecord {
  readonly authority: 'block' | 'hold' | 'payment-hold' | 'reservation';
  readonly authorityId: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly revision: number;
  readonly updatedAt: string;
  readonly origin: 'internal' | 'manual' | 'external';
  readonly provenanceSource?: string;
}

export type BookingAvailabilityPublicationRead =
  | {
      readonly kind: 'ok';
      readonly value: readonly BookingAvailabilityPublicationRecord[];
    }
  | { readonly kind: 'not-found' | 'conflict' | 'overflow' | 'unavailable' };

export interface BookingCalendarAvailabilityRepository {
  applyExternalConstraint(
    observation: AvailabilityConstraintObservation,
    context: Readonly<{
      requestHash: string;
      now: Date;
      systemActorId: string;
      idFactory: BookingCalendarIdFactory;
    }>
  ): Promise<BookingExternalAvailabilityMutation>;
  readPublication(
    request: AvailabilityPublicationRequest,
    now: Date
  ): Promise<BookingAvailabilityPublicationRead>;
}

interface ProviderOptions {
  readonly database?: BookingDatabase;
  readonly repository?: BookingCalendarAvailabilityRepository;
  readonly clock?: { readonly now: () => Date };
  readonly idFactory?: BookingCalendarIdFactory;
  readonly systemActorId?: string;
}

interface NormalizedProviderOptions {
  readonly repository: BookingCalendarAvailabilityRepository;
  readonly clock: { readonly now: () => Date };
  readonly idFactory: BookingCalendarIdFactory;
  readonly systemActorId: string;
}

function sha256(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(value), 'utf8')
    .digest('hex');
}

function validToken(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    TOKEN.test(value)
  );
}

function trustedNow(clock: { readonly now: () => Date }): Date {
  try {
    const value = clock.now();
    if (!(value instanceof Date) || !Number.isFinite(value.getTime()))
      throw new Error();
    return new Date(value.getTime());
  } catch {
    throw new TypeError('Booking availability clock returned an invalid date.');
  }
}

function nextId(factory: BookingCalendarIdFactory): string {
  const value = factory.next();
  if (!validToken(value, 36)) {
    throw new TypeError(
      'Booking availability id factory returned an invalid id.'
    );
  }
  return value;
}

function correlationFor(value: unknown): string {
  if (!value || typeof value !== 'object') return 'invalid-input';
  try {
    const correlationId = (value as { readonly correlationId?: unknown })
      .correlationId;
    return validToken(
      correlationId,
      calendarChannelBounds.correlationIdCharacters
    )
      ? correlationId
      : 'invalid-input';
  } catch {
    return 'invalid-input';
  }
}

function errorResult(
  correlationId: string,
  code: 'invalid-input' | 'not-found' | 'conflict' | 'unavailable'
): AvailabilityConstraintResult | AvailabilityPublicationResult {
  return Object.freeze({
    ok: false as const,
    error: Object.freeze({
      code,
      retryable: code === 'unavailable',
      correlationId
    })
  });
}

function constraintRequestHash(
  value: AvailabilityConstraintObservation
): string {
  return sha256([
    'booking-external-availability-v1',
    value.resourceReference,
    value.sourceCode,
    value.sourceKey,
    value.sourceRevision,
    value.state,
    value.startDate,
    value.endDate,
    value.observedAt,
    value.evidenceHash,
    value.idempotencyKey,
    value.correlationId
  ]);
}

function externalRecord(
  row: AvailabilityBlockRow
): BookingExternalAvailabilityRecord {
  if (
    row.origin !== 'external' ||
    row.sourceRevision < 1 ||
    !row.sourceEvidenceHash ||
    !HASH.test(row.sourceEvidenceHash) ||
    !row.sourceObservedAt
  ) {
    throw new TypeError(
      'Booking external availability evidence is incomplete.'
    );
  }
  return Object.freeze({
    id: row.id,
    resourceId: row.resourceId,
    sourceCode: row.sourceCode,
    sourceKey: row.sourceKey,
    sourceRevision: row.sourceRevision,
    state: row.state === 'released' ? 'cancelled' : 'active',
    startDate: row.startDate,
    endDate: row.endDate,
    observedAt: row.sourceObservedAt.toISOString(),
    evidenceHash: row.sourceEvidenceHash,
    version: row.lockVersion
  });
}

function exactObservation(
  row: AvailabilityBlockRow,
  value: AvailabilityConstraintObservation
): boolean {
  return (
    row.origin === 'external' &&
    row.sourceRevision === value.sourceRevision &&
    row.state === (value.state === 'cancelled' ? 'released' : 'active') &&
    row.startDate === value.startDate &&
    row.endDate === value.endDate &&
    row.sourceEvidenceHash === value.evidenceHash &&
    row.sourceObservedAt?.toISOString() === value.observedAt
  );
}

async function writeReceipt(
  tx: BookingTransaction,
  observation: AvailabilityConstraintObservation,
  requestHash: string,
  entityId: string,
  outcome: 'created' | 'updated' | 'released' | 'replayed',
  context: Readonly<{
    now: Date;
    idFactory: BookingCalendarIdFactory;
  }>
): Promise<void> {
  await tx.insert(bookingCommandReceipts).values({
    id: nextId(context.idFactory),
    operationId: APPLY_OPERATION_ID,
    requestId: observation.idempotencyKey,
    requestHash,
    entityType: 'booking_availability_block',
    entityId,
    outcome,
    createdAt: context.now,
    updatedAt: context.now
  });
}

async function auditConstraint(
  tx: BookingTransaction,
  observation: AvailabilityConstraintObservation,
  entityId: string,
  version: number,
  outcome: AvailabilityConstraintOutcome,
  context: Readonly<{
    now: Date;
    systemActorId: string;
  }>
): Promise<void> {
  await tx.insert(auditEvents).values({
    id: randomUUID(),
    actorId: context.systemActorId,
    action: 'booking.external-availability.apply',
    entityType: 'booking_availability_block',
    entityId,
    payload: {
      correlationId: observation.correlationId,
      sourceCode: observation.sourceCode,
      sourceRevision: observation.sourceRevision,
      state: observation.state,
      outcome,
      version
    },
    createdAt: context.now
  });
}

function publicationKey(authority: string, authorityId: string): string {
  return `${PUBLICATION_CONTRACT}:${authority}:${sha256([authority, authorityId])}`;
}

function publicationRecord(
  authority: BookingAvailabilityPublicationRecord['authority'],
  authorityId: string,
  startDate: string,
  endDate: string,
  revision: number,
  updatedAt: Date,
  origin: BookingAvailabilityPublicationRecord['origin'],
  provenanceSource?: string
): BookingAvailabilityPublicationRecord {
  return Object.freeze({
    authority,
    authorityId,
    startDate,
    endDate,
    revision,
    updatedAt: updatedAt.toISOString(),
    origin,
    ...(provenanceSource === undefined ? {} : { provenanceSource })
  });
}

/**
 * Booking-owned SQL adapter for the two provider-neutral availability ports.
 * External constraint updates share the same resource-first lock boundary as
 * Booking availability decisions and retain cancelled tombstones.
 */
export function createBookingCalendarAvailabilityRepository(
  database: BookingDatabase
): BookingCalendarAvailabilityRepository {
  const repository: BookingCalendarAvailabilityRepository = {
    async applyExternalConstraint(observation, context) {
      return retryBookingTransaction(
        () =>
          database.transaction(async (tx) => {
            const prior = (
              await tx
                .select()
                .from(bookingCommandReceipts)
                .where(
                  and(
                    eq(bookingCommandReceipts.operationId, APPLY_OPERATION_ID),
                    eq(
                      bookingCommandReceipts.requestId,
                      observation.idempotencyKey
                    )
                  )
                )
                .limit(1)
                .for('update')
            )[0];
            if (prior) {
              if (
                prior.requestHash !== context.requestHash ||
                prior.entityType !== 'booking_availability_block'
              )
                return { kind: 'conflict' };
              const replayed = (
                await tx
                  .select()
                  .from(bookingAvailabilityBlocks)
                  .where(eq(bookingAvailabilityBlocks.id, prior.entityId))
                  .limit(1)
                  .for('update')
              )[0];
              if (
                !replayed ||
                replayed.resourceId !== observation.resourceReference ||
                replayed.sourceCode !== observation.sourceCode ||
                replayed.sourceKey !== observation.sourceKey
              )
                return { kind: 'conflict' };
              return Object.freeze({
                kind: 'ok' as const,
                outcome: 'replayed' as const,
                value: externalRecord(replayed)
              });
            }

            const resource = (
              await tx
                .select()
                .from(bookingResources)
                .where(eq(bookingResources.id, observation.resourceReference))
                .limit(1)
                .for('update')
            )[0];
            if (!resource) return { kind: 'not-found' };
            if (resource.state !== 'active') return { kind: 'conflict' };

            const current = (
              await tx
                .select()
                .from(bookingAvailabilityBlocks)
                .where(
                  and(
                    eq(
                      bookingAvailabilityBlocks.resourceId,
                      observation.resourceReference
                    ),
                    eq(
                      bookingAvailabilityBlocks.sourceCode,
                      observation.sourceCode
                    ),
                    eq(
                      bookingAvailabilityBlocks.sourceKey,
                      observation.sourceKey
                    )
                  )
                )
                .limit(1)
                .for('update')
            )[0];

            if (!current) {
              const id = nextId(context.idFactory);
              const cancelled = observation.state === 'cancelled';
              await tx.insert(bookingAvailabilityBlocks).values({
                id,
                resourceId: observation.resourceReference,
                origin: 'external',
                sourceCode: observation.sourceCode,
                sourceKey: observation.sourceKey,
                sourceRevision: observation.sourceRevision,
                sourceEvidenceHash: observation.evidenceHash,
                sourceObservedAt: new Date(observation.observedAt),
                startDate: observation.startDate,
                endDate: observation.endDate,
                state: cancelled ? 'released' : 'active',
                createRequestId: observation.idempotencyKey,
                createRequestHash: context.requestHash,
                releaseRequestId: cancelled ? observation.idempotencyKey : null,
                releaseRequestHash: cancelled ? context.requestHash : null,
                releasedAt: cancelled ? context.now : null,
                lockVersion: 1,
                createdAt: context.now,
                updatedAt: context.now
              });
              const created = (
                await tx
                  .select()
                  .from(bookingAvailabilityBlocks)
                  .where(eq(bookingAvailabilityBlocks.id, id))
                  .limit(1)
                  .for('update')
              )[0];
              if (!created)
                throw new Error(
                  'Booking external constraint insertion failed.'
                );
              await writeReceipt(
                tx,
                observation,
                context.requestHash,
                id,
                cancelled ? 'released' : 'created',
                context
              );
              const value = externalRecord(created);
              await auditConstraint(
                tx,
                observation,
                id,
                value.version,
                'applied',
                context
              );
              return Object.freeze({
                kind: 'ok' as const,
                outcome: 'applied' as const,
                value
              });
            }
            if (current.origin !== 'external') return { kind: 'conflict' };

            if (observation.sourceRevision < current.sourceRevision) {
              await writeReceipt(
                tx,
                observation,
                context.requestHash,
                current.id,
                'replayed',
                context
              );
              const value = externalRecord(current);
              await auditConstraint(
                tx,
                observation,
                current.id,
                value.version,
                'ignored-stale',
                context
              );
              return Object.freeze({
                kind: 'ok' as const,
                outcome: 'ignored-stale' as const,
                value
              });
            }

            if (observation.sourceRevision === current.sourceRevision) {
              if (!exactObservation(current, observation))
                return { kind: 'conflict' };
              await writeReceipt(
                tx,
                observation,
                context.requestHash,
                current.id,
                'replayed',
                context
              );
              const value = externalRecord(current);
              await auditConstraint(
                tx,
                observation,
                current.id,
                value.version,
                'replayed',
                context
              );
              return Object.freeze({
                kind: 'ok' as const,
                outcome: 'replayed' as const,
                value
              });
            }

            const cancelled = observation.state === 'cancelled';
            await tx
              .update(bookingAvailabilityBlocks)
              .set({
                sourceRevision: observation.sourceRevision,
                sourceEvidenceHash: observation.evidenceHash,
                sourceObservedAt: new Date(observation.observedAt),
                startDate: observation.startDate,
                endDate: observation.endDate,
                state: cancelled ? 'released' : 'active',
                releaseRequestId: cancelled ? observation.idempotencyKey : null,
                releaseRequestHash: cancelled ? context.requestHash : null,
                releasedAt: cancelled ? context.now : null,
                lockVersion: current.lockVersion + 1,
                updatedAt: context.now
              })
              .where(
                and(
                  eq(bookingAvailabilityBlocks.id, current.id),
                  eq(bookingAvailabilityBlocks.lockVersion, current.lockVersion)
                )
              );
            const updated = (
              await tx
                .select()
                .from(bookingAvailabilityBlocks)
                .where(eq(bookingAvailabilityBlocks.id, current.id))
                .limit(1)
                .for('update')
            )[0];
            if (!updated || updated.lockVersion !== current.lockVersion + 1) {
              throw new Error(
                'Booking external constraint update lost its lock.'
              );
            }
            await writeReceipt(
              tx,
              observation,
              context.requestHash,
              current.id,
              cancelled ? 'released' : 'updated',
              context
            );
            const value = externalRecord(updated);
            await auditConstraint(
              tx,
              observation,
              current.id,
              value.version,
              'applied',
              context
            );
            return Object.freeze({
              kind: 'ok' as const,
              outcome: 'applied' as const,
              value
            });
          }),
        { allowDuplicateRace: true }
      );
    },

    async readPublication(request, now) {
      return database.transaction(async (tx) => {
        const resource = (
          await tx
            .select({ state: bookingResources.state })
            .from(bookingResources)
            .where(eq(bookingResources.id, request.resourceReference))
            .limit(1)
        )[0];
        if (!resource) return { kind: 'not-found' };
        if (resource.state !== 'active') return { kind: 'conflict' };

        const overlaps = (
          start: typeof bookingAvailabilityBlocks.startDate,
          end: typeof bookingAvailabilityBlocks.endDate
        ) =>
          and(lt(start, request.rangeEndDate), gt(end, request.rangeStartDate));
        const blocks = await tx
          .select()
          .from(bookingAvailabilityBlocks)
          .where(
            and(
              eq(
                bookingAvailabilityBlocks.resourceId,
                request.resourceReference
              ),
              eq(bookingAvailabilityBlocks.state, 'active'),
              overlaps(
                bookingAvailabilityBlocks.startDate,
                bookingAvailabilityBlocks.endDate
              )
            )
          )
          .orderBy(asc(bookingAvailabilityBlocks.id))
          .limit(calendarChannelBounds.publicationEntries + 1);
        const holds = await tx
          .select({
            id: bookingHolds.id,
            arrival: bookingHolds.arrival,
            departure: bookingHolds.departure,
            lockVersion: bookingHolds.lockVersion,
            updatedAt: bookingHolds.updatedAt
          })
          .from(bookingHolds)
          .where(
            and(
              eq(bookingHolds.resourceId, request.resourceReference),
              eq(bookingHolds.state, 'active'),
              gt(bookingHolds.expiresAt, now),
              lt(bookingHolds.arrival, request.rangeEndDate),
              gt(bookingHolds.departure, request.rangeStartDate)
            )
          )
          .orderBy(asc(bookingHolds.id))
          .limit(calendarChannelBounds.publicationEntries + 1);
        const paymentHolds = await tx
          .select({
            id: bookingPaymentHolds.id,
            arrival: bookingPaymentHolds.arrival,
            departure: bookingPaymentHolds.departure,
            lockVersion: bookingPaymentHolds.lockVersion,
            updatedAt: bookingPaymentHolds.updatedAt
          })
          .from(bookingPaymentHolds)
          .where(
            and(
              eq(bookingPaymentHolds.resourceId, request.resourceReference),
              eq(bookingPaymentHolds.state, 'active'),
              gt(bookingPaymentHolds.expiresAt, now),
              lt(bookingPaymentHolds.arrival, request.rangeEndDate),
              gt(bookingPaymentHolds.departure, request.rangeStartDate)
            )
          )
          .orderBy(asc(bookingPaymentHolds.id))
          .limit(calendarChannelBounds.publicationEntries + 1);
        const reservations = await tx
          .select({
            id: bookingReservations.id,
            arrival: bookingReservations.arrival,
            departure: bookingReservations.departure,
            lockVersion: bookingReservations.lockVersion,
            updatedAt: bookingReservations.updatedAt
          })
          .from(bookingReservations)
          .where(
            and(
              eq(bookingReservations.resourceId, request.resourceReference),
              inArray(bookingReservations.state, BLOCKING_RESERVATION_STATES),
              lt(bookingReservations.arrival, request.rangeEndDate),
              gt(bookingReservations.departure, request.rangeStartDate)
            )
          )
          .orderBy(asc(bookingReservations.id))
          .limit(calendarChannelBounds.publicationEntries + 1);

        if (
          blocks.length +
            holds.length +
            paymentHolds.length +
            reservations.length >
          calendarChannelBounds.publicationEntries
        )
          return { kind: 'overflow' };
        const value: BookingAvailabilityPublicationRecord[] = [
          ...blocks.map((row) =>
            publicationRecord(
              'block',
              row.id,
              row.startDate,
              row.endDate,
              row.lockVersion,
              row.updatedAt,
              row.origin === 'external' ? 'external' : 'manual',
              row.origin === 'external' ? row.sourceCode : undefined
            )
          ),
          ...holds.map((row) =>
            publicationRecord(
              'hold',
              row.id,
              row.arrival,
              row.departure,
              row.lockVersion,
              row.updatedAt,
              'internal'
            )
          ),
          ...paymentHolds.map((row) =>
            publicationRecord(
              'payment-hold',
              row.id,
              row.arrival,
              row.departure,
              row.lockVersion,
              row.updatedAt,
              'internal'
            )
          ),
          ...reservations.map((row) =>
            publicationRecord(
              'reservation',
              row.id,
              row.arrival,
              row.departure,
              row.lockVersion,
              row.updatedAt,
              'internal'
            )
          )
        ];
        return Object.freeze({
          kind: 'ok' as const,
          value: Object.freeze(value)
        });
      });
    }
  };
  return Object.freeze(repository);
}

function normalizeOptions(options: ProviderOptions): NormalizedProviderOptions {
  if (
    !options ||
    typeof options !== 'object' ||
    (!options.repository && !options.database) ||
    (options.repository && options.database) ||
    (options.systemActorId !== undefined &&
      !validToken(options.systemActorId, 36))
  ) {
    throw new TypeError(
      'Booking availability provider configuration is invalid.'
    );
  }
  return Object.freeze({
    repository:
      options.repository ??
      createBookingCalendarAvailabilityRepository(options.database!),
    clock: options.clock ?? Object.freeze({ now: () => new Date() }),
    idFactory: options.idFactory ?? Object.freeze({ next: randomUUID }),
    systemActorId: options.systemActorId ?? 'system'
  });
}

function createConstraintValue(
  optionsValue: ProviderOptions
): AvailabilityConstraintConsumerContract {
  const options = normalizeOptions(optionsValue);
  return Object.freeze({
    async applyConstraint(
      value: AvailabilityConstraintObservation
    ): Promise<AvailabilityConstraintResult> {
      const correlationId = correlationFor(value);
      let observation: AvailabilityConstraintObservation;
      try {
        observation = normalizeAvailabilityConstraintObservation(value);
      } catch {
        return errorResult(
          correlationId,
          'invalid-input'
        ) as AvailabilityConstraintResult;
      }
      try {
        const result = await options.repository.applyExternalConstraint(
          observation,
          Object.freeze({
            requestHash: constraintRequestHash(observation),
            now: trustedNow(options.clock),
            systemActorId: options.systemActorId,
            idFactory: options.idFactory
          })
        );
        if (result.kind !== 'ok') {
          return errorResult(
            observation.correlationId,
            result.kind === 'unavailable' ? 'unavailable' : result.kind
          ) as AvailabilityConstraintResult;
        }
        return normalizeAvailabilityConstraintResult(
          Object.freeze({
            ok: true as const,
            outcome: result.outcome,
            proof: Object.freeze({
              ...observation,
              proofVersion: 'availability-constraint-proof-v1' as const,
              constraintReference: result.value.id,
              consumerVersion: result.value.version
            })
          })
        );
      } catch {
        return errorResult(
          observation.correlationId,
          'unavailable'
        ) as AvailabilityConstraintResult;
      }
    }
  });
}

function createPublicationValue(
  optionsValue: ProviderOptions
): AvailabilityPublicationSourceContract {
  const options = normalizeOptions(optionsValue);
  return Object.freeze({
    async readAvailability(
      value: AvailabilityPublicationRequest
    ): Promise<AvailabilityPublicationResult> {
      const correlationId = correlationFor(value);
      let request: AvailabilityPublicationRequest;
      try {
        request = normalizeAvailabilityPublicationRequest(value);
      } catch {
        return errorResult(
          correlationId,
          'invalid-input'
        ) as AvailabilityPublicationResult;
      }
      try {
        const now = trustedNow(options.clock);
        const result = await options.repository.readPublication(request, now);
        if (result.kind !== 'ok') {
          return errorResult(
            request.correlationId,
            result.kind === 'overflow' || result.kind === 'unavailable'
              ? 'unavailable'
              : result.kind
          ) as AvailabilityPublicationResult;
        }
        const entries: AvailabilityPublicationEntry[] = result.value
          .map((record) =>
            Object.freeze({
              publicationKey: publicationKey(
                record.authority,
                record.authorityId
              ),
              startDate: record.startDate,
              endDate: record.endDate,
              revision: record.revision,
              updatedAt: record.updatedAt,
              origin: record.origin,
              ...(record.provenanceSource === undefined
                ? {}
                : { provenanceSource: record.provenanceSource })
            })
          )
          .sort((left, right) =>
            left.publicationKey.localeCompare(right.publicationKey)
          );
        const snapshotHash = sha256([
          PUBLICATION_CONTRACT,
          request.resourceReference,
          request.rangeStartDate,
          request.rangeEndDate,
          entries
        ]);
        return normalizeAvailabilityPublicationResult(
          Object.freeze({
            ok: true as const,
            value: Object.freeze({
              snapshotVersion: 'availability-publication-snapshot-v1' as const,
              snapshotHash,
              generatedAt: now.toISOString(),
              ...request,
              entries: Object.freeze(entries)
            })
          })
        );
      } catch {
        return errorResult(
          request.correlationId,
          'unavailable'
        ) as AvailabilityPublicationResult;
      }
    }
  });
}

export function createBookingAvailabilityConstraintProvider(
  options: ProviderOptions
): CapabilityProvider<AvailabilityConstraintConsumerContract> {
  return Object.freeze({
    capability: availabilityConstraintConsumerCapability,
    value: createConstraintValue(options)
  });
}

export function createBookingAvailabilityPublicationProvider(
  options: ProviderOptions
): CapabilityProvider<AvailabilityPublicationSourceContract> {
  return Object.freeze({
    capability: availabilityPublicationSourceCapability,
    value: createPublicationValue(options)
  });
}
