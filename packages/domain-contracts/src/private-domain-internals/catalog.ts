import { paymentCollectionStopCapability } from '../payment-collection-stop';
import {
  paymentAttemptResolutionCapability,
  paymentCollectionResolutionCapability
} from '../payment-collection-resolution';
import {
  availabilityConstraintConsumerCapability,
  availabilityPublicationSourceCapability
} from '../calendar-channel-capabilities';
import { paymentCancellationInspectionCapability } from '../payment-cancellation-inspection';
import { paymentCancellationCompletionCapability } from '../payment-cancellation-completion';
import { paymentObligationCancellationCapability } from '../payment-obligation-cancellation';
import { paymentPriceAdjustmentCapability } from '../payment-price-adjustment';
import { paymentRefundSettlementCapability } from '../payment-refund-settlement';
import { addressAssistanceCapability } from './address-assistance';
import {
  dataSubjectIdentityCapability,
  dataSubjectRetentionCapability
} from '@carlinacms/core/data-subject-retention';
import { legalReceiptCapability } from './legal-receipt';
import { outboundCommunicationTimelineCapability } from './outbound-communication';
import { partyDirectoryCapability } from './party-directory';
import {
  paymentCollectionCapability,
  paymentCollectionCapabilityV2,
  paymentSettlementConsumerCapability
} from './payment-collection';
import { paymentObligationProvisioningCapability } from './obligation-provisioning';
import { paymentCollectionPolicyCapability } from '../payment-provider-adapters';

export const privateDomainCapabilityCatalog = Object.freeze([
  partyDirectoryCapability,
  legalReceiptCapability,
  dataSubjectIdentityCapability,
  dataSubjectRetentionCapability,
  outboundCommunicationTimelineCapability,
  addressAssistanceCapability,
  availabilityConstraintConsumerCapability,
  availabilityPublicationSourceCapability,
  paymentCollectionCapability,
  paymentCollectionCapabilityV2,
  paymentSettlementConsumerCapability,
  paymentObligationProvisioningCapability,
  paymentObligationCancellationCapability,
  paymentCancellationInspectionCapability,
  paymentCollectionStopCapability,
  paymentPriceAdjustmentCapability,
  paymentRefundSettlementCapability,
  paymentCancellationCompletionCapability,
  paymentAttemptResolutionCapability,
  paymentCollectionResolutionCapability,
  paymentCollectionPolicyCapability
] as const);
