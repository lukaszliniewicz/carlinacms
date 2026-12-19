export const iCalendarAvailabilityBounds = Object.freeze({
  feedBytes: 2 * 1024 * 1024,
  events: 5_000,
  uidCharacters: 1_024,
  headerCharacters: 512,
  urlCharacters: 2_048,
  allowedOrigins: 16,
  redirectHops: 2,
  timeoutMilliseconds: 60_000,
  summaryCharacters: 100,
  productIdCharacters: 255,
  uidDomainCharacters: 253
} as const);

export type ICalendarAvailabilityState = 'active' | 'cancelled';

export type ICalendarEventSelection = 'all-events' | 'airbnb-reservations';

/**
 * Server-only normalized event. Provider identifiers are deliberately absent
 * from browser contracts; installation composition encrypts the two raw UID
 * fields before writing them through the Calendar repository.
 */
export interface ICalendarAvailabilityEvent {
  readonly providerEventKey: string;
  readonly providerEventReference: string;
  readonly iCalendarUid: string;
  readonly providerSequence: number;
  readonly state: ICalendarAvailabilityState;
  readonly startDate: string;
  readonly endDate: string;
  readonly observedAt: string;
  readonly evidenceHash: string;
}

export interface ICalendarAvailabilitySnapshot {
  readonly snapshotVersion: 'icalendar-availability-snapshot-v1';
  readonly snapshotHash: string;
  readonly events: readonly ICalendarAvailabilityEvent[];
}

export type ICalendarFeedReadResult =
  | {
      readonly kind: 'not-modified';
      readonly etag?: string;
      readonly lastModified?: string;
    }
  | {
      readonly kind: 'snapshot';
      readonly value: ICalendarAvailabilitySnapshot;
      readonly etag?: string;
      readonly lastModified?: string;
    };

export type ICalendarIntegrationErrorCode =
  | 'invalid-config'
  | 'invalid-feed'
  | 'feed-too-large'
  | 'feed-unavailable'
  | 'timeout';

export class ICalendarIntegrationError extends Error {
  constructor(
    readonly code: ICalendarIntegrationErrorCode,
    readonly retryable: boolean
  ) {
    super('iCalendar availability integration failed.');
    this.name = 'ICalendarIntegrationError';
  }
}

export interface ICalendarFeedReadRequest {
  readonly etag?: string;
  readonly lastModified?: string;
}

export interface ICalendarFeedClient {
  /** Binds conditional cursors to the local interpretation of a provider feed. */
  readonly snapshotProfile?: 'airbnb-reservations-v1';
  /**
   * Read the feed. `options.signal` aborts the request when a worker shuts
   * down, in addition to the client's own timeout.
   */
  read(
    request?: ICalendarFeedReadRequest,
    options?: { readonly signal?: AbortSignal }
  ): Promise<ICalendarFeedReadResult>;
}

export interface ICalendarFeedClientConfig {
  /** Bearer-sensitive server configuration; never include this in results. */
  readonly feedUrl: string;
  readonly allowedOrigins: readonly string[];
  readonly fetch?: typeof fetch;
  readonly maximumBytes?: number;
  readonly timeoutMilliseconds?: number;
  readonly userAgent?: string;
  /** Explicit opt-in; generic feeds continue importing all opaque events. */
  readonly eventSelection?: ICalendarEventSelection;
}

export interface ICalendarPublicationConfig {
  readonly productId: string;
  readonly uidDomain: string;
  readonly sourceCode: string;
  readonly summary: string;
}

export interface ICalendarPublication {
  readonly body: string;
  readonly contentType: 'text/calendar; charset=utf-8';
  readonly etag: string;
  readonly lastModified: string;
}
