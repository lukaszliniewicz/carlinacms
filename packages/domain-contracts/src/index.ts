import {
  normalizeAddressAssistanceSuggestResult,
  normalizeAddressAssistanceResolveResult
} from './private-domain-internals/address-assistance';
import {
  freezePaymentObligationProvisioningRequest,
  normalizePaymentObligationProvisioningResult
} from './private-domain-internals/obligation-provisioning';
import {
  freezePaymentCollectionRequest,
  freezePaymentCollectionRequestV2,
  freezePaymentCollectionReceiptV2,
  normalizePaymentCollectionResult,
  normalizePaymentCollectionResultV2,
  freezePaymentSettlementEvidence,
  normalizePaymentSettlementConsumerResult
} from './private-domain-internals/payment-collection';

export * from './payment-collection-resolution';
export * from './payment-collection-stop';
export * from './payment-cancellation-inspection';
export * from './payment-cancellation-completion';
export * from './payment-provider-adapters';
export * from './calendar-channel-capabilities';
export * from './payment-obligation-cancellation';
export * from './payment-price-adjustment';
export * from './payment-refund-settlement';

export type {
  PrivateDomainId,
  PrivateDomainCorrelationId
} from './private-domain-internals/shared';

export { privateDomainBounds } from './private-domain-internals/shared';

export type {
  PartyKind,
  PartyState,
  PartyNameSnapshot,
  PartyContactPointKind,
  PartyContactPointSnapshot,
  PartyAddressSnapshot,
  PartyProvenance,
  PartySnapshot,
  PartyCanonicalResolutionStatus,
  PartyCanonicalResolution,
  ResolvePartyRequest,
  ReadPartySnapshotRequest,
  PartyMatchReasonCode,
  PartyCandidate,
  FindPartyCandidatesRequest,
  UpsertPartyBySourceKeyRequest,
  PartyUpsertOutcome,
  UpsertPartyBySourceKeyResult,
  PartyDirectoryErrorCode,
  PartyDirectoryError,
  PartyDirectoryResult,
  PartyDirectoryContract,
  PartyDirectoryCapability
} from './private-domain-internals/party-directory';

export { partyDirectoryCapability } from './private-domain-internals/party-directory';

export type {
  AddressAssistanceSuggestion,
  AddressAssistanceAddress,
  AddressAssistanceSuggestRequest,
  AddressAssistanceResolveRequest,
  AddressAssistanceOutcome,
  AddressAssistanceResult,
  AddressAssistanceSuggestResult,
  AddressAssistanceResolveResult,
  AddressAssistanceContract,
  AddressAssistanceCapability
} from './private-domain-internals/address-assistance';

export {
  isValidAddressAssistanceSuggestRequest,
  validateAddressAssistanceSuggestRequest,
  isValidAddressAssistanceResolveRequest,
  validateAddressAssistanceResolveRequest,
  normalizeAddressAssistanceSuggestResult,
  normalizeAddressAssistanceResolveResult,
  addressAssistanceCapability
} from './private-domain-internals/address-assistance';

export type {
  LegalReceiptKind,
  LegalReceiptChannel,
  LegalReceiptRequest,
  LegalReceiptOutcome,
  LegalReceiptSnapshot,
  LegalReceiptErrorCode,
  LegalReceiptError,
  LegalReceiptResult,
  LegalReceiptContract,
  LegalReceiptCapability
} from './private-domain-internals/legal-receipt';

export { legalReceiptCapability } from './private-domain-internals/legal-receipt';

export type {
  OutboundCommunicationTimelineRequest,
  OutboundCommunicationTimelineOutcome,
  OutboundCommunicationTimelineError,
  OutboundCommunicationTimelineResult,
  OutboundCommunicationTimelineContract,
  OutboundCommunicationTimelineCapability
} from './private-domain-internals/outbound-communication';

export {
  isValidOutboundCommunicationTimelineRequest,
  validateOutboundCommunicationTimelineRequest,
  outboundCommunicationTimelineCapability
} from './private-domain-internals/outbound-communication';

export type {
  PaymentMinorAmount,
  PaymentCurrencyCode,
  PaymentCollectionOutcome,
  PaymentHostedAction,
  PaymentCollectionRequest,
  PaymentCollectionReceipt,
  PaymentCollectionErrorCode,
  PaymentCollectionError,
  PaymentCollectionResult,
  PaymentSettlementEvidence,
  PaymentSettlementConsumerOutcome,
  PaymentSettlementConsumerErrorCode,
  PaymentSettlementConsumerError,
  PaymentSettlementConsumerResult,
  PaymentCollectionContract,
  PaymentCollectionRequestV2,
  PaymentCollectionReceiptV2,
  PaymentCollectionResultV2,
  PaymentCollectionContractV2,
  PaymentSettlementConsumerContract,
  PaymentCollectionCapability,
  PaymentCollectionCapabilityV2,
  PaymentSettlementConsumerCapability
} from './private-domain-internals/payment-collection';

export {
  isValidPaymentCollectionRequest,
  freezePaymentCollectionRequest,
  isValidPaymentCollectionRequestV2,
  freezePaymentCollectionRequestV2,
  isValidPaymentCollectionReceiptV2,
  freezePaymentCollectionReceiptV2,
  isValidPaymentCollectionResult,
  normalizePaymentCollectionResult,
  isValidPaymentCollectionResultV2,
  normalizePaymentCollectionResultV2,
  isValidPaymentSettlementEvidence,
  freezePaymentSettlementEvidence,
  isValidPaymentSettlementConsumerResult,
  normalizePaymentSettlementConsumerResult,
  paymentCollectionCapability,
  paymentCollectionCapabilityV2,
  paymentSettlementConsumerCapability
} from './private-domain-internals/payment-collection';

export type {
  PaymentObligationKind,
  PaymentObligationProvisioningRequest,
  PaymentObligationProofV1,
  PaymentObligationProvisioningOutcome,
  PaymentObligationProvisioningError,
  PaymentObligationProvisioningResult,
  PaymentObligationProvisioningContract,
  PaymentObligationProvisioningCapability
} from './private-domain-internals/obligation-provisioning';

export {
  isValidPaymentObligationProvisioningRequest,
  freezePaymentObligationProvisioningRequest,
  isValidPaymentObligationProvisioningResult,
  normalizePaymentObligationProvisioningResult,
  paymentObligationProvisioningCapability
} from './private-domain-internals/obligation-provisioning';

export { privateDomainCapabilityCatalog } from './private-domain-internals/catalog';

// Public compatibility names remain facade-owned and retain function identity.
export const freezeAddressAssistanceSuggestResult =
  normalizeAddressAssistanceSuggestResult;
export const freezeAddressAssistanceResolveResult =
  normalizeAddressAssistanceResolveResult;
export const normalizePaymentObligationProvisioningRequest =
  freezePaymentObligationProvisioningRequest;
export const freezePaymentObligationProvisioningResult =
  normalizePaymentObligationProvisioningResult;
export const normalizePaymentCollectionRequest = freezePaymentCollectionRequest;
export const normalizePaymentCollectionRequestV2 =
  freezePaymentCollectionRequestV2;
export const normalizePaymentCollectionReceiptV2 =
  freezePaymentCollectionReceiptV2;
export const freezePaymentCollectionResult = normalizePaymentCollectionResult;
export const freezePaymentCollectionResultV2 =
  normalizePaymentCollectionResultV2;
export const normalizePaymentSettlementEvidence =
  freezePaymentSettlementEvidence;
export const freezePaymentSettlementConsumerResult =
  normalizePaymentSettlementConsumerResult;
