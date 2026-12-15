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
  DataSubjectDataClass,
  DataSubjectRetentionOperation,
  RetentionBlockerCode,
  DataSubjectCoverageBlockerCode,
  RetentionCompletionOutcome,
  DataSubjectReference,
  DataSubjectIdentityCanonicalState,
  DataSubjectIdentityRequest,
  DataSubjectIdentityResolution,
  DataSubjectIdentityErrorCode,
  DataSubjectIdentityError,
  DataSubjectIdentityResolutionResult,
  DataSubjectIdentityResolver,
  DataSubjectParticipantDescriptor,
  DataSubjectParticipantObservation,
  DataSubjectCoverageReport,
  DataSubjectJsonValue,
  DataSubjectExportRecord,
  DataSubjectExportRequest,
  DataSubjectExportResult,
  DataSubjectRetentionExportResult,
  DataSubjectActionEvidence,
  DataSubjectInspection,
  DataSubjectRectificationField,
  DataSubjectRectificationRequest,
  DataSubjectAnonymizationRequest,
  DataSubjectRetentionParticipant,
  DataSubjectRetentionOperationResult,
  DataSubjectRetentionCoordinator,
  DataSubjectRetentionRequestId,
  DataSubjectRetentionAuditReferenceV2,
  TrustedDataSubjectRetentionAuditContextV2,
  DataSubjectRetentionReviewTokenCarrierReferenceV2,
  TrustedDataSubjectRetentionReviewTokenCarrierV2,
  DataSubjectRetentionRequestBase,
  DataSubjectRetentionParticipantContext,
  DataSubjectRetentionExecutionContext,
  DataSubjectRetentionParticipantExportRequestV2,
  DataSubjectRetentionParticipantRectificationRequestV2,
  DataSubjectRetentionParticipantAnonymizationRequestV2,
  DataSubjectRetentionExportRequestV2,
  DataSubjectRetentionRectificationRequestV2,
  DataSubjectRetentionAnonymizationRequestV2,
  DataSubjectRetentionRestrictRequestV2,
  DataSubjectRetentionRedactRequestV2,
  DataSubjectRetentionLegalHoldRequestV2,
  DataSubjectRetentionOperationRequestV2,
  DataSubjectRetentionActionOperation,
  DataSubjectRetentionMutationOperation,
  DataSubjectRetentionMutationRequestV2,
  DataSubjectRetentionIdentityEvidenceV2,
  DataSubjectInspectionV2,
  DataSubjectExportResultV2,
  DataSubjectActionEvidenceV2,
  DataSubjectRetentionInspectionResultV2,
  DataSubjectRetentionExportResultV2,
  DataSubjectRetentionOperationResultV2,
  DataSubjectRectificationActionEvidenceV2,
  DataSubjectAnonymizationRole,
  DataSubjectRetentionParticipantRegistrationV2,
  DataSubjectRetentionParticipantSnapshotV2,
  DataSubjectRetentionCompositionV2,
  DataSubjectRetentionCoordinatorV2Options,
  DataSubjectRetentionRectificationDispatchGroupV2,
  DataSubjectRetentionRectificationDispatchPlanV2,
  DataSubjectRetentionRectificationResultV2,
  DataSubjectRetentionParticipantV2,
  DataSubjectRetentionCoordinatorV2,
  DataSubjectIdentityCapability,
  DataSubjectRetentionCapability
} from './private-domain-internals/retention';

export {
  evaluateDataSubjectCoverage,
  evaluateDataSubjectExport,
  evaluateDataSubjectOperation,
  normalizeDataSubjectRetentionCompositionV2,
  isValidDataSubjectRetentionRequestId,
  validateDataSubjectRetentionRequestId,
  isValidDataSubjectIdentityResolution,
  freezeDataSubjectIdentityResolution,
  validateDataSubjectIdentityResolution,
  freezeDataSubjectRetentionParticipantContext,
  freezeDataSubjectRetentionExecutionContext,
  isNormalizedDataSubjectRetentionCompositionV2,
  validateNormalizedDataSubjectRetentionCompositionV2,
  createDataSubjectRetentionRectificationDispatchPlanV2,
  evaluateDataSubjectRectificationV2,
  evaluateDataSubjectInspectionV2,
  evaluateDataSubjectExportV2,
  evaluateDataSubjectOperationV2,
  dataSubjectIdentityCapability,
  dataSubjectRetentionCapability,
  dataSubjectRetentionParticipantCollection
} from './private-domain-internals/retention';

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
