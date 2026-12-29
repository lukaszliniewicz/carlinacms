import type {
  CmsModule,
  OperationAdapterDefinition,
  OperationDefinition
} from '@carlinacms/core/cms-registry';
import {
  bookingPublicReservationConfirmOperation,
  bookingPublicReservationOfferOperation,
  bookingPublicReservationPreparePaymentDetailsOperation,
  bookingPublicReservationPaymentOperation,
  bookingPublicReservationSubmitOperation
} from './public/definition';
import {
  bookingLocaleMessageKeys,
  defaultBookingLocaleMessages
} from './messages';

const restOmission =
  'Booking reaches agents through its MCP tools, which an installation mounts explicitly; the module mounts no REST operation routes.';
const attestedRestOmission = `${restOmission} This operation also requires an explicit operator attestation, which its MCP tool carries.`;

function operation(
  id: string,
  kind: OperationDefinition['kind'],
  description: string,
  options: {
    readonly optimisticLock?: boolean;
    readonly auditAction?: string;
    readonly entityType?: string;
    readonly action: string;
    readonly automationReason?: string;
    /**
     * The MCP tool requires `operatorAttested: true`, and the command needs
     * `booking:attest`, an administrator scope no preset grants, instead of
     * `booking:write`.
     */
    readonly attested?: boolean;
  }
): OperationDefinition {
  const adapters: OperationAdapterDefinition = {
    ui: { actions: [options.action] },
    mcp: { name: id.replace(/[.-]/gu, '_'), title: description },
    omitted: {
      rest: options.attested ? attestedRestOmission : restOmission
    }
  };
  return {
    id,
    moduleId: 'booking',
    kind,
    description,
    policy: {
      audiences: ['staff', 'api'],
      role: 'admin',
      scopes: [
        kind === 'command'
          ? options.attested
            ? 'booking:attest'
            : 'booking:write'
          : 'booking:read'
      ],
      sideEffect: kind === 'command' ? 'immediate-live' : 'none',
      idempotency: kind === 'command' ? 'required' : 'none',
      optimisticLock: options.optimisticLock ?? false,
      dataClassification: 'restricted',
      automation: kind === 'command' ? 'human-confirmed' : 'automatic',
      automationReason:
        options.automationReason ??
        'Booking availability is an administrator-controlled operational surface.',
      ...(options.attested ? { attestation: 'operator' as const } : {}),
      ...(options.auditAction
        ? {
            audit: {
              action: options.auditAction,
              entityType: options.entityType ?? 'booking_resource'
            }
          }
        : {})
    },
    adapters
  };
}

/**
 * Booking's domain operations are private/admin-only except for its deliberately
 * guarded public reservation protocol operations. No REST, SEO, or edit
 * projection is contributed by the module. Its reservation screen is staff-only.
 */
export const bookingCmsModule = {
  id: 'booking',
  label: 'Booking',
  version: '1.0.0',
  engineVersion: '^0.17.0',
  dependencies: [
    { id: 'core', version: '^1.0.0' },
    { id: 'crm', version: '^1.0.0' }
  ],
  messageNamespaces: [
    {
      id: 'booking.ui',
      moduleId: 'booking',
      keys: bookingLocaleMessageKeys,
      defaultMessages: defaultBookingLocaleMessages
    }
  ],
  contributions: [
    {
      id: 'booking.admin.reservations.navigation',
      moduleId: 'booking',
      kind: 'admin-navigation',
      description: 'Private reservation browsing and stay progress.',
      path: '/admin/booking/reservations',
      label: 'Reservations',
      labels: { pl: 'Rezerwacje', de: 'Reservierungen' },
      icon: 'calendar',
      role: 'admin'
    },
    {
      id: 'booking.admin.reservations.screen',
      moduleId: 'booking',
      kind: 'admin-screen',
      description:
        'Private reservation details and human-verified stay progress.',
      path: '/admin/booking/reservations',
      methods: ['GET', 'POST']
    }
  ],
  operations: [
    operation(
      'booking.communication.status.list',
      'query',
      'Read private Booking email delivery status and messages requiring review.',
      { action: 'admin.booking.communication-list' }
    ),
    operation(
      'booking.reservation.cancellation.read',
      'query',
      'Staff cancellation read for a confirmed payment-backed reservation.',
      {
        action: 'admin.booking.reservation-cancellation-read',
        automationReason:
          'Staff review the saved cancellation policy and explicitly authorize refunds and inventory release.'
      }
    ),
    operation(
      'booking.reservation.cancellation.preview',
      'query',
      'Staff cancellation preview for a confirmed payment-backed reservation.',
      {
        action: 'admin.booking.reservation-cancellation-preview',
        automationReason:
          'Staff review the saved cancellation policy and explicitly authorize refunds and inventory release.'
      }
    ),
    operation(
      'booking.reservation.cancellation.request',
      'command',
      'Staff cancellation request for a confirmed payment-backed reservation.',
      {
        action: 'admin.booking.reservation-cancellation-request',
        attested: true,
        automationReason:
          'Staff review the saved cancellation policy and explicitly authorize refunds and inventory release.',
        optimisticLock: true,
        auditAction: 'booking.reservation.cancellation.request',
        entityType: 'booking_cancellation_request'
      }
    ),
    operation(
      'booking.reservation.awaiting.list',
      'query',
      'List bookings that wait for their first payment, the most urgent first.',
      { action: 'admin.booking.reservation-awaiting-list' }
    ),
    operation(
      'booking.reservation.price.read',
      'query',
      'Read the present price, party, payments and price adjustments of a booking.',
      { action: 'admin.booking.reservation-price-read' }
    ),
    operation(
      'booking.reservation.price.preview',
      'query',
      'Preview a discount, a charge or a changed party on a booking, with its effect on the balance and refunds.',
      { action: 'admin.booking.reservation-price-preview' }
    ),
    operation(
      'booking.reservation.price.adjust',
      'command',
      'Change the price or party of a booking after it was made; money due back is refunded.',
      {
        action: 'admin.booking.reservation-price-adjust',
        attested: true,
        automationReason:
          'Staff agree every price change with the guest and authorize the refund it may cause.',
        auditAction: 'booking.reservation.price.adjust',
        entityType: 'booking_reservation_adjustment'
      }
    ),
    operation(
      'booking.reservation.refund.unconfirmed.list',
      'query',
      'List refunds that the payment provider has not confirmed for more than a day, the oldest first.',
      { action: 'admin.booking.reservation-refund-unconfirmed-list' }
    ),
    operation(
      'booking.reservation.refund.check',
      'command',
      'Ask the payment provider again about an unconfirmed refund and record its answer. The lookup sends no money.',
      {
        action: 'admin.booking.reservation-refund-check',
        automationReason:
          'A refund that the provider turns out to have is recorded. A waiting cancellation then carries on and sends what it has yet to send.',
        auditAction: 'booking.reservation.refund.check',
        entityType: 'booking_reservation'
      }
    ),
    operation(
      'booking.reservation.refund.settle',
      'command',
      'Mark an unconfirmed refund as failed after a person saw in the payment provider dashboard that it does not exist. A waiting cancellation then carries on and sends what it has yet to send (unsentMinor).',
      {
        action: 'admin.booking.reservation-refund-settle',
        attested: true,
        automationReason:
          'Only a person can check the payment provider dashboard, and the guest is then paid another way.',
        auditAction: 'booking.reservation.refund.settle',
        entityType: 'booking_reservation'
      }
    ),
    operation(
      'booking.resource.list',
      'query',
      'List private booking resources.',
      { action: 'admin.booking.resource-list' }
    ),
    operation(
      'booking.resource.read',
      'query',
      'Read one private booking resource.',
      { action: 'admin.booking.resource-read' }
    ),
    operation(
      'booking.resource.create',
      'command',
      'Create a booking resource.',
      {
        action: 'admin.booking.resource-create',
        auditAction: 'booking.resource.create'
      }
    ),
    operation(
      'booking.resource.update',
      'command',
      'Update an active booking resource.',
      {
        action: 'admin.booking.resource-update',
        optimisticLock: true,
        auditAction: 'booking.resource.update'
      }
    ),
    operation(
      'booking.resource.archive',
      'command',
      'Archive a resource after all active blocks are released.',
      {
        action: 'admin.booking.resource-archive',
        optimisticLock: true,
        auditAction: 'booking.resource.archive'
      }
    ),
    operation(
      'booking.availability-block.list',
      'query',
      'List private availability blocks.',
      { action: 'admin.booking.block-list' }
    ),
    operation(
      'booking.availability-block.create',
      'command',
      'Create an independently blocking availability interval.',
      {
        action: 'admin.booking.block-create',
        auditAction: 'booking.availability-block.create',
        entityType: 'booking_availability_block'
      }
    ),
    operation(
      'booking.availability-block.release',
      'command',
      'Release an active availability block.',
      {
        action: 'admin.booking.block-release',
        optimisticLock: true,
        auditAction: 'booking.availability-block.release',
        entityType: 'booking_availability_block'
      }
    ),
    operation(
      'booking.pricing-plan.list',
      'query',
      'List private pricing plans for a resource.',
      { action: 'admin.booking.pricing-plan-list' }
    ),
    operation(
      'booking.pricing-plan.read',
      'query',
      'Read a private pricing plan and its versioned rules.',
      { action: 'admin.booking.pricing-plan-read' }
    ),
    operation(
      'booking.pricing-plan.create-draft',
      'command',
      'Create a draft pricing plan for an active resource.',
      {
        action: 'admin.booking.pricing-plan-create-draft',
        auditAction: 'booking.pricing-plan.create-draft',
        entityType: 'booking_pricing_plan'
      }
    ),
    operation(
      'booking.pricing-plan.replace-rules',
      'command',
      'Replace all rules on a draft pricing plan atomically.',
      {
        action: 'admin.booking.pricing-plan-replace-rules',
        optimisticLock: true,
        auditAction: 'booking.pricing-plan.replace-rules',
        entityType: 'booking_pricing_plan'
      }
    ),
    operation(
      'booking.pricing-plan.preview',
      'query',
      'Evaluate a private pricing plan without persisting a quote.',
      { action: 'admin.booking.pricing-plan-preview' }
    ),
    operation(
      'booking.pricing-plan.publish',
      'command',
      'Publish a validated draft pricing plan and retire the prior active plan.',
      {
        action: 'admin.booking.pricing-plan-publish',
        optimisticLock: true,
        auditAction: 'booking.pricing-plan.publish',
        entityType: 'booking_pricing_plan'
      }
    ),
    operation(
      'booking.pricing-plan.retire',
      'command',
      'Retire the active pricing plan for a resource.',
      {
        action: 'admin.booking.pricing-plan-retire',
        optimisticLock: true,
        auditAction: 'booking.pricing-plan.retire',
        entityType: 'booking_pricing_plan'
      }
    ),
    operation(
      'booking.reservation-policy.list',
      'query',
      'List private reservation policies for a resource.',
      { action: 'admin.booking.reservation-policy-list' }
    ),
    operation(
      'booking.reservation-policy.read',
      'query',
      'Read one private immutable reservation policy snapshot.',
      { action: 'admin.booking.reservation-policy-read' }
    ),
    operation(
      'booking.reservation-policy.create-draft',
      'command',
      'Create a draft reservation policy with every controller-supplied rule.',
      {
        action: 'admin.booking.reservation-policy-create-draft',
        auditAction: 'booking.reservation-policy.create-draft',
        entityType: 'booking_reservation_policy'
      }
    ),
    operation(
      'booking.reservation-policy.replace',
      'command',
      'Replace a draft reservation policy under optimistic locking.',
      {
        action: 'admin.booking.reservation-policy-replace',
        optimisticLock: true,
        auditAction: 'booking.reservation-policy.replace',
        entityType: 'booking_reservation_policy'
      }
    ),
    operation(
      'booking.reservation-policy.publish',
      'command',
      'Publish a validated immutable reservation policy and retire the prior active policy.',
      {
        action: 'admin.booking.reservation-policy-publish',
        attested: true,
        optimisticLock: true,
        auditAction: 'booking.reservation-policy.publish',
        entityType: 'booking_reservation_policy'
      }
    ),
    operation(
      'booking.reservation-policy.retire',
      'command',
      'Retire the active reservation policy for a resource.',
      {
        action: 'admin.booking.reservation-policy-retire',
        optimisticLock: true,
        auditAction: 'booking.reservation-policy.retire',
        entityType: 'booking_reservation_policy'
      }
    ),
    operation(
      'booking.quote.list',
      'query',
      'List private immutable booking quotes.',
      { action: 'admin.booking.quote-list' }
    ),
    operation(
      'booking.quote.read',
      'query',
      'Read one private immutable booking quote.',
      { action: 'admin.booking.quote-read' }
    ),
    operation(
      'booking.quote.issue',
      'command',
      'Issue an immutable private offer quote from the current active pricing plan.',
      {
        action: 'admin.booking.quote-issue',
        auditAction: 'booking.quote.issue',
        entityType: 'booking_quote'
      }
    ),
    operation(
      'booking.hold.list',
      'query',
      'List private booking holds with database-UTC expiry projection.',
      { action: 'admin.booking.hold-list' }
    ),
    operation('booking.hold.read', 'query', 'Read one private booking hold.', {
      action: 'admin.booking.hold-read'
    }),
    operation(
      'booking.hold.create',
      'command',
      'Create an expiring private hold for an offered quote.',
      {
        action: 'admin.booking.hold-create',
        auditAction: 'booking.hold.create',
        entityType: 'booking_hold'
      }
    ),
    operation(
      'booking.hold.extend',
      'command',
      'Extend an active private booking hold before its quote expires.',
      {
        action: 'admin.booking.hold-extend',
        optimisticLock: true,
        auditAction: 'booking.hold.extend',
        entityType: 'booking_hold'
      }
    ),
    operation(
      'booking.hold.release',
      'command',
      'Release an active private booking hold.',
      {
        action: 'admin.booking.hold-release',
        optimisticLock: true,
        auditAction: 'booking.hold.release',
        entityType: 'booking_hold'
      }
    ),
    operation(
      'booking.reservation.check-in',
      'command',
      'Record a human-verified reservation stay transition.',
      {
        action: 'admin.booking.reservation-check-in',
        attested: true,
        optimisticLock: true,
        auditAction: 'booking.reservation.check-in',
        entityType: 'booking_reservation',
        automationReason:
          'Arrival and departure require on-site staff attestation.'
      }
    ),
    operation(
      'booking.reservation.complete',
      'command',
      'Record a human-verified reservation stay transition.',
      {
        action: 'admin.booking.reservation-complete',
        attested: true,
        optimisticLock: true,
        auditAction: 'booking.reservation.complete',
        entityType: 'booking_reservation',
        automationReason:
          'Arrival and departure require on-site staff attestation.'
      }
    ),
    operation(
      'booking.reservation.list',
      'query',
      'List private booking reservations.',
      { action: 'admin.booking.reservation-list' }
    ),
    operation(
      'booking.reservation.read',
      'query',
      'Read one private booking reservation.',
      { action: 'admin.booking.reservation-read' }
    ),
    operation(
      'booking.reservation.confirm',
      'command',
      'Confirm one prepared, evidence-bound private reservation intake.',
      {
        action: 'admin.booking.reservation-confirm',
        optimisticLock: true,
        auditAction: 'booking.reservation.confirm',
        entityType: 'booking_reservation'
      }
    ),
    bookingPublicReservationSubmitOperation,
    bookingPublicReservationOfferOperation,
    bookingPublicReservationConfirmOperation,
    bookingPublicReservationPreparePaymentDetailsOperation,
    bookingPublicReservationPaymentOperation
  ]
} as const satisfies CmsModule;
