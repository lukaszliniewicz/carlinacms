export const GOOGLE_CALENDAR_API_BASE_URL =
  'https://www.googleapis.com/calendar/v3' as const;
export const GOOGLE_CALENDAR_OWNED_EVENTS_SCOPE =
  'https://www.googleapis.com/auth/calendar.events.owned' as const;
export const GOOGLE_CALENDAR_SHARED_EVENTS_SCOPE =
  'https://www.googleapis.com/auth/calendar.events' as const;
export const GOOGLE_CALENDAR_LIST_READ_SCOPE =
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly' as const;

export const googleCalendarBounds = Object.freeze({
  bodyBytes: 2 * 1024 * 1024,
  calendarIdCharacters: 1_024,
  clientIdCharacters: 512,
  clientSecretCharacters: 512,
  codeCharacters: 2_048,
  eventIdCharacters: 1_024,
  events: 10_000,
  headerCharacters: 2_048,
  pages: 100,
  providerReferenceCharacters: 2_048,
  refreshTokenCharacters: 4_096,
  stateCharacters: 512,
  summaryCharacters: 100,
  syncTokenCharacters: 4_096,
  timeoutMilliseconds: 60_000,
  watchIdCharacters: 64,
  watchResourceCharacters: 1_024,
  watchTokenCharacters: 256
} as const);

export type GoogleCalendarPermissionProfile = 'owned' | 'shared';
export type GoogleCalendarAccessRole = 'owner' | 'writer';

export type GoogleCalendarIntegrationErrorCode =
  | 'invalid-config'
  | 'invalid-request'
  | 'invalid-response'
  | 'unauthorized'
  | 'forbidden'
  | 'not-found'
  | 'conflict'
  | 'rate-limited'
  | 'unavailable'
  | 'timeout'
  | 'full-sync-required'
  | 'unsupported-event';

export class GoogleCalendarIntegrationError extends Error {
  constructor(
    readonly code: GoogleCalendarIntegrationErrorCode,
    readonly retryable: boolean
  ) {
    super('Google Calendar integration failed.');
    this.name = 'GoogleCalendarIntegrationError';
  }
}

export interface GoogleCalendarOAuthConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly redirectUri: string;
  readonly permissionProfile: GoogleCalendarPermissionProfile;
}

export interface GoogleCalendarAuthorizationRequest {
  readonly state: string;
}

export interface GoogleCalendarPreparedAuthorization {
  readonly url: string;
  /** Server-session value paired with the OAuth state; never sent to the browser as content. */
  readonly codeVerifier: string;
}

export interface GoogleCalendarAuthorizationCode {
  readonly code: string;
  readonly codeVerifier: string;
}

/** Server-only credential result; installation composition encrypts it at rest. */
export interface GoogleCalendarOAuthGrant {
  readonly refreshToken: string;
  readonly grantedScopes: readonly string[];
}

export interface GoogleCalendarAccessTokenProvider {
  getAccessToken(): Promise<string>;
}

export interface GoogleCalendarOAuthClient {
  prepareAuthorization(
    request: GoogleCalendarAuthorizationRequest
  ): Promise<GoogleCalendarPreparedAuthorization>;
  exchangeAuthorizationCode(
    request: GoogleCalendarAuthorizationCode
  ): Promise<GoogleCalendarOAuthGrant>;
  createAccessTokenProvider(
    refreshToken: string
  ): GoogleCalendarAccessTokenProvider;
}

export interface GoogleCalendarTarget {
  readonly providerCalendarKey: string;
  readonly accessRole: GoogleCalendarAccessRole;
  readonly timezone: string;
}

export type GoogleCalendarAvailabilityEvent =
  | {
      readonly state: 'active';
      readonly providerEventKey: string;
      readonly providerEventReference: string;
      readonly iCalendarUid: string;
      readonly providerEtag: string;
      readonly providerSequence: number;
      readonly startDate: string;
      readonly endDate: string;
      readonly observedAt: string;
      readonly evidenceHash: string;
    }
  | {
      /** Cancellation/free tombstone; the Calendar domain resolves prior dates. */
      readonly state: 'cancelled';
      readonly providerEventKey: string;
      readonly providerEventReference: string;
      readonly iCalendarUid?: string;
      readonly providerEtag?: string;
      readonly providerSequence: number;
      readonly observedAt: string;
      readonly evidenceHash: string;
    };

export interface GoogleCalendarSyncRequest {
  readonly mode: 'full' | 'incremental';
  /** Required only for full sync; inclusive RFC 3339 lower bound. */
  readonly timeMin?: string;
  /** Required only for incremental sync and kept opaque. */
  readonly syncToken?: string;
}

export interface GoogleCalendarSyncResult {
  readonly mode: 'full' | 'incremental';
  readonly nextSyncToken: string;
  readonly events: readonly GoogleCalendarAvailabilityEvent[];
  readonly snapshotHash: string;
}

export interface GoogleCalendarPublicationRequest {
  readonly publicationKey: string;
  readonly sourceRevision: number;
  readonly state: 'active' | 'cancelled';
  readonly startDate: string;
  readonly endDate: string;
}

export interface GoogleCalendarPublicationResult {
  readonly kind: 'created' | 'updated' | 'cancelled' | 'replay';
  readonly providerEventReference: string;
  readonly providerEtag?: string;
  readonly evidenceHash: string;
}

export interface GoogleCalendarPublicationCancellationRequest {
  readonly publicationKeyHash: string;
  readonly sourceRevision: number;
  readonly providerEventReference: string;
  readonly providerEtag?: string;
}

export interface GoogleCalendarWatchRequest {
  readonly channelId: string;
  readonly channelToken: string;
  readonly callbackUrl: string;
  readonly expiration?: string;
}

export interface GoogleCalendarWatch {
  readonly channelId: string;
  readonly resourceId: string;
  readonly resourceUri: string;
  readonly expiration?: string;
}

export interface GoogleCalendarStopWatchRequest {
  readonly channelId: string;
  readonly resourceId: string;
}

export interface GoogleCalendarApiClientConfig {
  /** Exact configured calendar ID; the implicit `primary` alias is rejected. */
  readonly calendarId: string;
  readonly permissionProfile: GoogleCalendarPermissionProfile;
  readonly accessTokenProvider: GoogleCalendarAccessTokenProvider;
  readonly publicationSummary: string;
  readonly fetch?: typeof fetch;
  readonly timeoutMilliseconds?: number;
  readonly clock?: { readonly now: () => Date };
}

/** What a call made on behalf of a durable job may be told about it. */
export interface GoogleCalendarProviderCallContext {
  /** Aborts when the worker shuts down; the call then fails as unavailable. */
  readonly signal?: AbortSignal;
}

export interface GoogleCalendarExecutionContext extends GoogleCalendarProviderCallContext {
  readonly checkpoint: () => Promise<void>;
}

export interface GoogleCalendarApiClient {
  verifyTarget(): Promise<GoogleCalendarTarget>;
  sync(
    request: GoogleCalendarSyncRequest,
    context?: GoogleCalendarExecutionContext
  ): Promise<GoogleCalendarSyncResult>;
  publish(
    request: GoogleCalendarPublicationRequest,
    context?: GoogleCalendarProviderCallContext
  ): Promise<GoogleCalendarPublicationResult>;
  cancelPublication(
    request: GoogleCalendarPublicationCancellationRequest,
    context?: GoogleCalendarProviderCallContext
  ): Promise<GoogleCalendarPublicationResult>;
  createWatch(
    request: GoogleCalendarWatchRequest
  ): Promise<GoogleCalendarWatch>;
  stopWatch(request: GoogleCalendarStopWatchRequest): Promise<void>;
}

export interface GoogleCalendarNotificationExpectation {
  readonly channelId: string;
  readonly resourceId: string;
  readonly channelTokenHash: string;
}

export interface VerifiedGoogleCalendarNotification {
  readonly resourceState: 'sync' | 'exists' | 'not_exists';
  readonly messageNumber: string;
  readonly expiration?: string;
}
