export type CalendarConnectionDirection = 'import' | 'export' | 'bidirectional';
export type CalendarConnectionState = 'active' | 'paused' | 'revoked';
export type CalendarSyncStatus =
  'never-synced' | 'running' | 'healthy' | 'stale' | 'error';
export type CalendarEventState = 'active' | 'cancelled';
export type CalendarEventOrigin = 'remote' | 'carlinacms';
export type CalendarConstraintDeliveryState =
  'pending' | 'applied' | 'ignored-stale' | 'suppressed' | 'error';
export type CalendarPublicationState = 'active' | 'cancelled';

/** One deployment-configured channel as the setup screen lists it. */
export interface CalendarConfiguredChannelPresentation {
  readonly code: string;
  readonly label: string;
  readonly provider: string;
  /** The provider's name for administrators, for example "Google Calendar". */
  readonly providerLabel: string;
  readonly direction: CalendarConnectionDirection;
  readonly timezone: string;
  readonly installed: boolean;
}

/** What the channel setup screen loads. */
export interface CalendarChannelSetupScreenData {
  readonly channels: readonly CalendarConfiguredChannelPresentation[];
  readonly requestId: string;
}

export interface CalendarConnectionSummary {
  readonly id: string;
  readonly code: string;
  readonly label: string;
  readonly providerKey: string;
  /** Installation-owned secret/configuration reference, not a credential. */
  readonly credentialReference: string;
  /** Opaque authority-domain resource reference; never display text. */
  readonly resourceReference: string;
  readonly direction: CalendarConnectionDirection;
  readonly timezone: string;
  readonly state: CalendarConnectionState;
  readonly stalenessThresholdSeconds: number;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly revokedAt?: string;
}

/** Private health projection. Cursor/token/provider exception values are absent. */
export interface CalendarSyncStateSummary {
  readonly connectionId: string;
  readonly status: CalendarSyncStatus;
  readonly cursorPresent: boolean;
  readonly consecutiveFailures: number;
  readonly lastFullSyncAt?: string;
  readonly lastIncrementalSyncAt?: string;
  readonly lastAttemptAt?: string;
  readonly lastSuccessAt?: string;
  readonly nextReconcileAt?: string;
  readonly lastErrorCode?: string;
  readonly version: number;
  readonly updatedAt: string;
}

/** Private normalized event projection; no summary, attendee, guest, or raw ID. */
export interface CalendarEventSummary {
  readonly id: string;
  readonly connectionId: string;
  readonly providerEventKey: string;
  readonly recurrenceKey?: string;
  readonly sequence: number;
  readonly state: CalendarEventState;
  readonly origin: CalendarEventOrigin;
  readonly startDate: string;
  readonly endDate: string;
  readonly observedAt: string;
  readonly evidenceHash: string;
  readonly sourceRevision: number;
  readonly constraintDeliveryState: CalendarConstraintDeliveryState;
  readonly constraintReference?: string;
  readonly constraintConsumerVersion?: number;
  readonly version: number;
  readonly updatedAt: string;
}

/** Private outbound state; provider IDs and ETags remain server-only. */
export interface CalendarPublicationSummary {
  readonly id: string;
  readonly connectionId: string;
  readonly publicationKeyHash: string;
  readonly sourceRevision: number;
  readonly state: CalendarPublicationState;
  readonly evidenceHash: string;
  readonly lastPublishedAt: string;
  readonly version: number;
  readonly updatedAt: string;
}
