import { randomUUID } from 'node:crypto';
import { enqueueDurableWorkInTransaction } from '@carlinacms/sveltekit/server/durable-work';
import { bookingScheduledMailDispatches } from './db-schema';
import { getBookingCommunicationTemplate } from './communication-catalogue';
import { renderBookingCommunication } from './communication-renderer';
import {
  normalizeBookingCommunicationDispatchConfiguration,
  type BookingCommunicationDispatchConfiguration
} from './communication-dispatch';
import {
  BOOKING_SCHEDULED_COMMUNICATION_CONTRACT_VERSION,
  BOOKING_SCHEDULED_COMMUNICATION_OWNER,
  type BookingScheduledCommunicationTopic
} from './scheduled-communication-contracts';
import type {
  ScheduledTx,
  Resource,
  Intake
} from './scheduled-communication-source';

const DAY = 86_400_000;

function retention(now: Date, days: number): Date {
  const value = new Date(now.getTime() + days * DAY);
  if (
    !Number.isFinite(value.getTime()) ||
    value <= now ||
    value.getUTCFullYear() > 9999
  ) {
    throw new Error('Booking scheduled retention is invalid.');
  }
  return new Date(Math.floor(value.getTime() / 1000) * 1000);
}
export function later(a: Date, b: Date): Date {
  return a > b ? a : b;
}
function earlier(a: Date, b: Date): Date {
  return a < b ? a : b;
}
function ceilSecond(value: Date): Date {
  return new Date(Math.ceil(value.getTime() / 1000) * 1000);
}

interface SnapshotInput {
  readonly basis: 'payment' | 'arrival';
  readonly topic: BookingScheduledCommunicationTopic;
  readonly resource: Resource;
  readonly intake: Intake;
  readonly reservationId: string | null;
  readonly scheduleId: string | null;
  readonly itemId: string | null;
  readonly holdId: string | null;
  readonly sourceHash: string;
  readonly policyVersion: number;
  readonly policyHash: string;
  readonly recipientKind: 'guest' | 'internal';
  readonly recipient: string;
  readonly locale: 'pl' | 'en' | 'de';
  readonly variables: Readonly<Record<string, string>>;
  readonly templateVersion: number;
  readonly now: Date;
  readonly availableAt: Date;
  readonly eligibleUntil: Date;
  readonly configuration: BookingCommunicationDispatchConfiguration;
}
export async function persistSnapshot(
  tx: ScheduledTx,
  input: SnapshotInput
): Promise<boolean> {
  for (const value of [input.now, input.availableAt, input.eligibleUntil]) {
    if (
      !(value instanceof Date) ||
      !Number.isFinite(value.getTime()) ||
      value.getUTCFullYear() < 1000 ||
      value.getUTCFullYear() > 9999
    ) {
      throw new TypeError('Booking scheduled communication time is invalid.');
    }
  }
  const configuration = normalizeBookingCommunicationDispatchConfiguration(
    input.configuration
  )!;
  const retentionExpiresAt = retention(input.now, configuration.retentionDays);
  const until = earlier(input.eligibleUntil, retentionExpiresAt);
  const availableAt = later(input.now, input.availableAt);
  const jobAvailableAt = ceilSecond(availableAt);
  if (jobAvailableAt >= until || input.now >= until) return false;
  const id = randomUUID();
  const template = getBookingCommunicationTemplate(
    input.topic,
    input.locale,
    input.recipientKind,
    input.templateVersion
  );
  const rendered = renderBookingCommunication(template, input.variables);
  const entityId = input.itemId ?? input.reservationId;
  if (!entityId)
    throw new Error('Booking scheduled source identity is invalid.');
  const deduplicationKey = `booking-scheduled:${entityId}:${input.topic}`;
  const correlationId = `booking:${input.intake.id}`;
  const queued = await enqueueDurableWorkInTransaction(
    tx,
    {
      owner: BOOKING_SCHEDULED_COMMUNICATION_OWNER,
      topic: input.topic,
      payload: {
        contractVersion: BOOKING_SCHEDULED_COMMUNICATION_CONTRACT_VERSION,
        dispatchId: id
      },
      payloadClassification: 'personal',
      deduplicationKey,
      correlationId,
      availableAt: jobAvailableAt,
      retentionExpiresAt
    },
    { now: () => input.now }
  );
  if (queued.duplicate)
    throw new Error('Booking scheduled durable work unexpectedly duplicated.');
  const persistedRetention = new Date(queued.job.retentionExpiresAt.getTime());
  const persistedUntil = earlier(until, persistedRetention);
  if (persistedUntil <= availableAt)
    throw new Error('Booking scheduled retention precision is invalid.');
  await tx.insert(bookingScheduledMailDispatches).values({
    id,
    partyId: input.intake.partyId,
    topic: input.topic,
    recipientKind: input.recipientKind,
    recipient: input.recipient,
    locale: input.locale,
    templateId: rendered.metadata.templateId,
    templateVersion: rendered.metadata.templateVersion,
    templateHash: rendered.metadata.templateHash,
    renderedSubject: rendered.subject,
    renderedText: rendered.text,
    renderedHash: rendered.renderedHash,
    messageId: `<booking.${id}@${configuration.messageIdDomain}>`,
    deduplicationKey,
    correlationId,
    outboxJobId: queued.job.id,
    dispatchState: 'queued',
    privacyState: 'active',
    privacyVersion: 1,
    retentionExpiresAt: persistedRetention,
    createdAt: input.now,
    basis: input.basis,
    resourceId: input.resource.id,
    intakeId: input.intake.id,
    reservationId: input.reservationId,
    paymentScheduleId: input.scheduleId,
    paymentScheduleItemId: input.itemId,
    paymentHoldId: input.holdId,
    sourceHash: input.sourceHash,
    policyVersion: input.policyVersion,
    policyHash: input.policyHash,
    availableAt,
    eligibleUntil: persistedUntil
  });
  return true;
}
