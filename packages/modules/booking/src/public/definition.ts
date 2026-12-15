import type { OperationDefinition } from '@carlinacms/core/cms-registry';
import {
  BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_OPERATION_ID
} from './contracts';

function browserFormPolicy(
  id: string,
  formFields: Readonly<{
    readonly csrf: string;
    readonly idempotencyKey: string;
    readonly honeypot: string;
    readonly abuseProof: string;
  }>,
  description: string,
  dataClassification: 'internal' | 'personal'
) {
  return {
    id,
    moduleId: 'booking' as const,
    kind: 'command' as const,
    description,
    policy: {
      audiences: ['public-protocol'] as const,
      scopes: [] as const,
      sideEffect: 'immediate-live' as const,
      idempotency: 'required' as const,
      optimisticLock: false as const,
      dataClassification,
      automation: 'automatic' as const,
      audit: {
        action: id,
        entityType: 'booking_public_reservation'
      },
      publicProtocol: {
        id,
        transport: 'browser-form' as const,
        origin: 'same-origin-required' as const,
        csrf: 'required' as const,
        abuseProtection: 'required' as const,
        errorDisclosure: 'field-validation-only' as const,
        externalEffects: 'durable-required' as const,
        browserForm: {
          csrfField: formFields.csrf,
          idempotencyKeyField: formFields.idempotencyKey,
          honeypotField: formFields.honeypot,
          abuseProofField: formFields.abuseProof
        }
      }
    }
  } as const satisfies OperationDefinition;
}

/**
 * Public Booking operations are guarded browser-form commands. They deliberately
 * have no UI, REST, OpenAPI, MCP, staff, or guest adapter: an installation
 * mounts the route and supplies the trusted server callback explicitly.
 */
export const bookingPublicReservationSubmitOperation = {
  id: BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
  moduleId: 'booking',
  kind: 'command',
  description: 'Submit one guarded no-payment public reservation request.',
  policy: {
    audiences: ['public-protocol'],
    scopes: [],
    sideEffect: 'immediate-live',
    idempotency: 'required',
    optimisticLock: false,
    dataClassification: 'personal',
    automation: 'automatic',
    audit: {
      action: BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
      entityType: 'booking_public_reservation'
    },
    publicProtocol: {
      id: BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
      transport: 'browser-form',
      origin: 'same-origin-required',
      csrf: 'required',
      abuseProtection: 'required',
      errorDisclosure: 'field-validation-only',
      externalEffects: 'durable-required',
      browserForm: {
        csrfField: BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS.csrf,
        idempotencyKeyField:
          BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS.idempotencyKey,
        honeypotField: BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS.honeypot,
        abuseProofField:
          BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS.abuseProof
      }
    }
  }
} as const satisfies OperationDefinition;

/**
 * Phase 5C offer operation. It creates a short-lived quote/hold flow through
 * an installation binding, but the browser contract contains stay facts only.
 */
export const bookingPublicReservationOfferOperation = browserFormPolicy(
  BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
  'Create one guarded public reservation offer for a stay.',
  'internal'
);

/**
 * Phase 5C confirmation operation. Stay facts, quote, hold, intake, and
 * reservation identities are carried by the server-side resume capability;
 * only details and exact legal evidence cross this browser boundary.
 */
export const bookingPublicReservationConfirmOperation = browserFormPolicy(
  BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
  'Confirm one guarded public reservation from a server-owned offer flow.',
  'personal'
);

/**
 * Provider-neutral payment start. The server-owned resume carrier is the only
 * operation input; browser forms contribute transport fields, but no domain
 * fields or payment/provider identity.
 */
export const bookingPublicReservationPaymentOperation = browserFormPolicy(
  BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
  'Start one guarded public reservation payment from a server-owned resume flow.',
  'internal'
);

/**
 * The payment-required details form has the exact existing confirmation
 * field contract. Its installed coordinator resolves CRM/legal evidence, then
 * calls Booking's durable preparation seam; it never confirms a reservation.
 */
export const bookingPublicReservationPreparePaymentDetailsOperation =
  browserFormPolicy(
    BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID,
    BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
    'Prepare guarded public reservation details before payment.',
    'personal'
  );
