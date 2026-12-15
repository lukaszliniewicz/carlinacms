export type PrivateDomainId = string;
export type PrivateDomainCorrelationId = string;

/**
 * The limits are part of the v1 wire contract. Providers must validate these
 * limits before accepting input or returning a DTO; they must not silently
 * widen them. Keeping them here makes the bounds available to browser/editor
 * code without importing a server implementation.
 */
export const privateDomainBounds = Object.freeze({
  idCharacters: 256,
  correlationIdCharacters: 128,
  sourceCharacters: 64,
  sourceKeyCharacters: 256,
  displayTextCharacters: 1_024,
  fieldCodeCharacters: 128,
  participantLabelCharacters: 128,
  partyNames: 8,
  contactPoints: 16,
  addresses: 8,
  provenanceEntries: 16,
  candidateResults: 32,
  matchReasonCodes: 8,
  blockerCodes: 16,
  participantDataClasses: 16,
  participantOperations: 16,
  participants: 64,
  identityFamilyMembers: 128,
  identityRedirectDepth: 16,
  familyCommitmentCharacters: 64,
  legalDocumentCodeCharacters: 128,
  legalDocumentVersionLabelCharacters: 64,
  legalDocumentLocaleCharacters: 35,
  legalReceiptSubjectIdCharacters: 36,
  legalReceiptPartyIdCharacters: 120,
  legalReceiptIdCharacters: 36,
  legalReceiptRequestIdCharacters: 128,
  legalReceiptContentHashCharacters: 64,
  outboundCommunicationPartyIdCharacters: 36,
  outboundCommunicationDispatchIdCharacters: 96,
  outboundCommunicationOwnerCharacters: 64,
  outboundCommunicationTopicCharacters: 128,
  outboundCommunicationLocaleCharacters: 35,
  addressAssistanceQueryCharacters: 256,
  addressAssistanceLocaleCharacters: 35,
  addressAssistanceCountryCodes: 16,
  addressAssistanceSessionReferenceCharacters: 256,
  addressAssistanceSuggestionReferenceCharacters: 256,
  addressAssistanceSuggestionPrimaryCharacters: 512,
  addressAssistanceSuggestionSecondaryCharacters: 512,
  addressAssistanceSuggestions: 32,
  addressAssistanceStreetAddressCharacters: 256,
  addressAssistancePostalCodeCharacters: 64,
  addressAssistanceLocalityCharacters: 128,
  addressAssistanceRegionCharacters: 128,
  addressAssistanceCountryCodeCharacters: 2,
  retentionRequestIdCharacters: 128,
  paymentIdCharacters: 36,
  paymentOwnerReferenceCharacters: 120,
  paymentIdempotencyKeyCharacters: 128,
  paymentOwnerRequestHashCharacters: 64,
  paymentCurrencyCharacters: 3,
  paymentHostedActionUrlCharacters: 2_048,
  paymentTimestampCharacters: 32,
  exportRecords: 5_000,
  exportFieldsPerRecord: 128,
  exportJsonObjectKeys: 128,
  exportJsonArrayItems: 256,
  exportJsonDepth: 8,
  exportJsonStringCharacters: 4_096,
  exportMaxBytes: 10_000_000,
  rectificationFields: 128
} as const);

export function hasPrivateDomainControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 31 || code === 127) return true;
  }
  return false;
}
