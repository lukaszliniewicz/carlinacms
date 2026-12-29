import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addressAssistanceCapability,
  availabilityConstraintConsumerCapability,
  availabilityPublicationSourceCapability,
  privateDomainBounds,
  partyDirectoryCapability,
  legalReceiptCapability,
  outboundCommunicationTimelineCapability,
  isValidOutboundCommunicationTimelineRequest,
  isValidAddressAssistanceSuggestRequest,
  isValidAddressAssistanceResolveRequest,
  normalizeAddressAssistanceSuggestResult,
  normalizeAddressAssistanceResolveResult,
  privateDomainCapabilityCatalog,
  paymentCollectionCapability,
  paymentCollectionCapabilityV2,
  paymentObligationProvisioningCapability,
  paymentObligationCancellationCapability,
  paymentCancellationInspectionCapability,
  paymentCollectionStopCapability,
  paymentPriceAdjustmentCapability,
  paymentRefundSettlementCapability,
  paymentCancellationCompletionCapability,
  paymentAttemptResolutionCapability,
  paymentCollectionPolicyCapability,
  paymentCollectionResolutionCapability,
  paymentSettlementConsumerCapability,
  type PartyDirectoryContract,
  type LegalReceiptContract,
  type LegalReceiptRequest,
  type AddressAssistanceContract
} from '@carlinacms/domain-contracts';
import {
  dataSubjectRetentionCapability,
  dataSubjectIdentityCapability,
  evaluateDataSubjectCoverage,
  evaluateDataSubjectExport,
  evaluateDataSubjectOperation,
  evaluateDataSubjectExportV2,
  evaluateDataSubjectOperationV2,
  evaluateDataSubjectInspectionV2,
  createDataSubjectRetentionRectificationDispatchPlanV2,
  evaluateDataSubjectRectificationV2,
  freezeDataSubjectIdentityResolution,
  isValidDataSubjectIdentityResolution,
  normalizeDataSubjectRetentionCompositionV2,
  type DataSubjectActionEvidenceV2,
  type DataSubjectRectificationActionEvidenceV2,
  type DataSubjectIdentityResolver,
  type DataSubjectIdentityResolution,
  type DataSubjectInspectionV2,
  type DataSubjectRetentionParticipantRegistrationV2,
  type DataSubjectRetentionParticipantV2,
  type DataSubjectRetentionExportRequestV2,
  type DataSubjectRetentionRectificationRequestV2,
  type DataSubjectExportResultV2,
  type DataSubjectRetentionCoordinator
} from '@carlinacms/core/data-subject-retention';

describe('private domain capability contracts', () => {
  it('publishes exact frozen capability identities and descriptors', () => {
    expect(partyDirectoryCapability).toMatchObject({
      id: 'crm.party-directory',
      version: 1
    });
    expect(dataSubjectRetentionCapability).toMatchObject({
      id: 'privacy.data-subject-retention',
      version: 2
    });
    expect(dataSubjectIdentityCapability).toMatchObject({
      id: 'privacy.data-subject-identity',
      version: 1
    });
    expect(legalReceiptCapability).toMatchObject({
      id: 'legal.document-receipt',
      version: 1,
      description:
        'Record exact localized legal-document presentation and acknowledgement evidence.'
    });
    expect(outboundCommunicationTimelineCapability).toMatchObject({
      id: 'crm.outbound-communication-timeline',
      version: 1
    });
    expect(paymentObligationProvisioningCapability).toMatchObject({
      id: 'payments.obligation-provisioning',
      version: 1,
      description: expect.stringContaining('deadline')
    });
    expect(paymentCancellationCompletionCapability).toMatchObject({
      id: 'payments.cancellation-completion',
      version: 2
    });
    expect(paymentCollectionCapability).toMatchObject({
      id: 'payments.collection',
      version: 1
    });
    expect(paymentCollectionCapabilityV2).toMatchObject({
      id: 'payments.collection',
      version: 2,
      description: expect.stringContaining('authority deadline')
    });
    expect(Object.isFrozen(partyDirectoryCapability)).toBe(true);
    expect(Object.isFrozen(legalReceiptCapability)).toBe(true);
    expect(Object.isFrozen(dataSubjectRetentionCapability)).toBe(true);
    expect(Object.isFrozen(dataSubjectIdentityCapability)).toBe(true);
    expect(Object.isFrozen(outboundCommunicationTimelineCapability)).toBe(true);
    expect(Object.isFrozen(privateDomainCapabilityCatalog)).toBe(true);
    expect(Object.isFrozen(paymentCollectionCapability)).toBe(true);
    expect(Object.isFrozen(paymentCollectionCapabilityV2)).toBe(true);
    expect(Object.isFrozen(paymentObligationProvisioningCapability)).toBe(true);
    expect(Object.isFrozen(paymentCancellationCompletionCapability)).toBe(true);
    expect(Object.isFrozen(paymentSettlementConsumerCapability)).toBe(true);
    expect(privateDomainCapabilityCatalog).toEqual([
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
    ]);
    expect(partyDirectoryCapability.version).toBe(1);
    expect(legalReceiptCapability.version).toBe(1);
    expect(dataSubjectRetentionCapability.version).toBe(2);
    expect(dataSubjectIdentityCapability.version).toBe(1);
    expect(privateDomainBounds.exportMaxBytes).toBe(10_000_000);
    expect(privateDomainBounds.identityFamilyMembers).toBe(128);
    expect(privateDomainBounds.identityRedirectDepth).toBe(16);
    expect(privateDomainBounds.familyCommitmentCharacters).toBe(64);
    expect(privateDomainBounds.legalDocumentCodeCharacters).toBe(128);
    expect(privateDomainBounds.legalDocumentVersionLabelCharacters).toBe(64);
    expect(privateDomainBounds.legalDocumentLocaleCharacters).toBe(35);
    expect(privateDomainBounds.legalReceiptSubjectIdCharacters).toBe(36);
    expect(privateDomainBounds.legalReceiptPartyIdCharacters).toBe(120);
    expect(privateDomainBounds.legalReceiptIdCharacters).toBe(36);
    expect(privateDomainBounds.legalReceiptRequestIdCharacters).toBe(128);
    expect(privateDomainBounds.legalReceiptContentHashCharacters).toBe(64);
    expect(privateDomainBounds.outboundCommunicationPartyIdCharacters).toBe(36);
    expect(privateDomainBounds.outboundCommunicationDispatchIdCharacters).toBe(
      96
    );
    expect(privateDomainBounds.outboundCommunicationOwnerCharacters).toBe(64);
    expect(privateDomainBounds.outboundCommunicationTopicCharacters).toBe(128);
    expect(dataSubjectRetentionCapability.description).toContain('fail-closed');
  });

  it('publishes and validates the optional transient address-assistance contract', () => {
    expect(addressAssistanceCapability).toMatchObject({
      id: 'address.assistance',
      version: 1
    });
    expect(Object.isFrozen(addressAssistanceCapability)).toBe(true);
    expect(privateDomainCapabilityCatalog).toContain(
      addressAssistanceCapability
    );

    const request = {
      query: 'ul. Długa 1, Kraków',
      locale: 'pl-PL',
      countryCodes: ['PL', 'DE'],
      sessionReference: 'session-reference-opaque'
    };
    expect(isValidAddressAssistanceSuggestRequest(request)).toBe(true);
    expect(
      isValidAddressAssistanceSuggestRequest({
        ...request,
        query: ' '.repeat(
          privateDomainBounds.addressAssistanceQueryCharacters + 1
        )
      })
    ).toBe(false);
    expect(
      isValidAddressAssistanceSuggestRequest({
        ...request,
        countryCodes: Array.from(
          { length: privateDomainBounds.addressAssistanceCountryCodes + 1 },
          () => 'PL'
        )
      })
    ).toBe(false);
    expect(
      isValidAddressAssistanceSuggestRequest({
        ...request,
        countryCodes: ['pl']
      })
    ).toBe(false);
    expect(
      isValidAddressAssistanceSuggestRequest({
        ...request,
        extra: 'provider-payload'
      })
    ).toBe(false);
    expect(
      isValidAddressAssistanceSuggestRequest({
        ...request,
        sessionReference: 'x'.repeat(
          privateDomainBounds.addressAssistanceSessionReferenceCharacters + 1
        )
      })
    ).toBe(false);

    const resolveRequest = {
      suggestionReference: 'opaque-suggestion-reference',
      sessionReference: request.sessionReference
    };
    expect(isValidAddressAssistanceResolveRequest(resolveRequest)).toBe(true);
    expect(
      isValidAddressAssistanceResolveRequest({
        ...resolveRequest,
        suggestionReference: ''
      })
    ).toBe(false);

    const contract: AddressAssistanceContract = {
      async suggest(received) {
        expect(received).toEqual(request);
        return normalizeAddressAssistanceSuggestResult({
          ok: true,
          outcome: 'ok',
          value: [
            {
              reference: 'opaque-suggestion-reference',
              primary: 'ul. Długa 1',
              secondary: '31-001 Kraków, PL'
            }
          ]
        });
      },
      async resolveSuggestion(received) {
        expect(received).toEqual(resolveRequest);
        return normalizeAddressAssistanceResolveResult({
          ok: true,
          outcome: 'ok',
          value: {
            streetAddress: 'ul. Długa 1',
            postalCode: '31-001',
            locality: 'Kraków',
            region: 'mazowieckie',
            countryCode: 'PL'
          }
        });
      }
    };
    expect(contract).toBeDefined();
  });

  it('normalizes only closed address-assistance outcomes and freezes returned DTOs', () => {
    const suggestions = normalizeAddressAssistanceSuggestResult({
      ok: true,
      outcome: 'ok',
      value: [
        {
          reference: 'opaque-1',
          primary: 'ul. Długa 1',
          secondary: '31-001 Kraków, PL'
        }
      ]
    });
    expect(suggestions).toEqual({
      ok: true,
      outcome: 'ok',
      value: [
        {
          reference: 'opaque-1',
          primary: 'ul. Długa 1',
          secondary: '31-001 Kraków, PL'
        }
      ]
    });
    expect(Object.isFrozen(suggestions)).toBe(true);
    if (suggestions.ok) {
      expect(Object.isFrozen(suggestions.value)).toBe(true);
      expect(Object.isFrozen(suggestions.value[0])).toBe(true);
    }

    const address = normalizeAddressAssistanceResolveResult({
      ok: true,
      outcome: 'ok',
      value: {
        streetAddress: 'ul. Długa 1',
        postalCode: '31-001',
        locality: 'Kraków',
        countryCode: 'PL'
      }
    });
    expect(Object.isFrozen(address)).toBe(true);
    if (address.ok) {
      expect(Object.isFrozen(address.value)).toBe(true);
      expect(address.value).toEqual({
        streetAddress: 'ul. Długa 1',
        postalCode: '31-001',
        locality: 'Kraków',
        countryCode: 'PL'
      });
    }

    for (const outcome of ['unavailable', 'not-found', 'invalid'] as const) {
      const result = normalizeAddressAssistanceSuggestResult({
        ok: false,
        outcome
      });
      expect(result).toEqual({ ok: false, outcome });
      expect(Object.isFrozen(result)).toBe(true);
    }

    expect(() =>
      normalizeAddressAssistanceSuggestResult({
        ok: false,
        outcome: 'provider-error',
        providerMessage: 'secret'
      })
    ).toThrow();
    expect(() =>
      normalizeAddressAssistanceSuggestResult({
        ok: true,
        outcome: 'ok',
        value: [
          {
            reference: 'opaque-1',
            primary: 'ul. Długa 1',
            secondary: '31-001 Kraków, PL',
            coordinates: { latitude: 1, longitude: 2 }
          }
        ]
      })
    ).toThrow();
    expect(() =>
      normalizeAddressAssistanceResolveResult({
        ok: true,
        outcome: 'ok',
        value: {
          streetAddress: 'ul. Długa 1',
          postalCode: '31-001',
          locality: 'Kraków',
          countryCode: 'PL',
          providerId: 'secret'
        }
      })
    ).toThrow();
    expect(() =>
      normalizeAddressAssistanceResolveResult({
        ok: true,
        outcome: 'ok',
        value: {
          streetAddress: 'ul. Długa 1',
          postalCode: '31-001',
          locality: 'Kraków',
          countryCode: 'pl'
        }
      })
    ).toThrow();
  });

  it('validates the exact metadata-only outbound communication timeline request', () => {
    const request = {
      partyId: 'party-1',
      dispatchId: 'dispatch-1',
      owner: 'carlinacms.booking',
      topic: 'reservation-confirmation',
      locale: 'pl-PL',
      acceptedAt: '2026-08-27T12:00:00.123Z',
      correlationId: 'worker-correlation-1'
    };
    expect(isValidOutboundCommunicationTimelineRequest(request)).toBe(true);
    expect(
      isValidOutboundCommunicationTimelineRequest({ ...request, extra: true })
    ).toBe(false);
    expect(
      isValidOutboundCommunicationTimelineRequest(
        Object.assign({ ...request }, { [Symbol('extra')]: true })
      )
    ).toBe(false);
    const accessor = { ...request } as Record<string, unknown>;
    Object.defineProperty(accessor, 'topic', {
      enumerable: true,
      get: () => request.topic
    });
    expect(isValidOutboundCommunicationTimelineRequest(accessor)).toBe(false);
    expect(
      isValidOutboundCommunicationTimelineRequest({
        ...request,
        acceptedAt: 'not-a-date'
      })
    ).toBe(false);
    expect(
      isValidOutboundCommunicationTimelineRequest({
        ...request,
        acceptedAt: '2026-08-27T12:00:00Z'
      })
    ).toBe(false);
    expect(
      isValidOutboundCommunicationTimelineRequest({
        ...request,
        owner: 'Booking.Owner'
      })
    ).toBe(false);
    expect(
      isValidOutboundCommunicationTimelineRequest({
        ...request,
        correlationId: 'worker correlation'
      })
    ).toBe(false);
  });

  it('validates and freezes complete identity context for v2 participants', () => {
    const identity: DataSubjectIdentityResolution = {
      requestedSubjectId: 'subject-2',
      canonicalSubjectId: 'subject-1',
      memberSubjectIds: ['subject-1', 'subject-2'],
      familyCommitment: 'a'.repeat(
        privateDomainBounds.familyCommitmentCharacters
      ),
      canonicalState: 'active',
      canonicalVersion: 3,
      correlationId: 'correlation-v2'
    };
    expect(
      isValidDataSubjectIdentityResolution(identity, 'correlation-v2')
    ).toBe(true);
    const frozen = freezeDataSubjectIdentityResolution(
      identity,
      'correlation-v2'
    );
    expect(Object.isFrozen(frozen)).toBe(true);
    expect(Object.isFrozen(frozen.memberSubjectIds)).toBe(true);
    expect(frozen).toEqual(identity);
    expect(
      isValidDataSubjectIdentityResolution(
        {
          ...identity,
          requestedSubjectId: 'subject-1',
          canonicalSubjectId: 'subject-1',
          memberSubjectIds: ['subject-1']
        },
        'correlation-v2'
      )
    ).toBe(true);

    const invalidCases: DataSubjectIdentityResolution[] = [
      { ...identity, memberSubjectIds: ['subject-2', 'subject-1'] },
      { ...identity, memberSubjectIds: ['subject-1', 'subject-1'] },
      { ...identity, requestedSubjectId: 'missing' },
      {
        ...identity,
        familyCommitment: 'A'.repeat(
          privateDomainBounds.familyCommitmentCharacters
        )
      },
      { ...identity, canonicalVersion: Number.MAX_SAFE_INTEGER + 1 },
      { ...identity, canonicalState: 'merged' as 'active' }
    ];
    for (const invalid of invalidCases) {
      expect(
        isValidDataSubjectIdentityResolution(invalid, 'correlation-v2')
      ).toBe(false);
      expect(() =>
        freezeDataSubjectIdentityResolution(invalid, 'correlation-v2')
      ).toThrow();
    }
    expect(
      isValidDataSubjectIdentityResolution(identity, 'other-correlation')
    ).toBe(false);
  });

  it('keeps legal receipts provider-neutral and separate from optional purpose state', async () => {
    const request: LegalReceiptRequest = {
      subjectId: 'subject-legal-1',
      partyId: 'party-1',
      receiptId: 'receipt-1',
      documentCode: 'terms',
      versionLabel: '2026-08',
      locale: 'pl',
      kind: 'acknowledged',
      channel: 'web',
      requestId: 'receipt-request-1',
      occurredAt: new Date('2026-08-25T12:00:00.000Z'),
      correlationId: 'legal-correlation-1'
    };
    const provider: LegalReceiptContract = {
      async recordReceipt(received) {
        expect(received).toEqual(request);
        return {
          ok: true,
          outcome: 'recorded',
          value: {
            receiptId: received.receiptId,
            subjectId: received.subjectId,
            partyId: received.partyId,
            documentCode: received.documentCode,
            versionLabel: received.versionLabel,
            locale: received.locale,
            contentHash: 'a'.repeat(
              privateDomainBounds.legalReceiptContentHashCharacters
            ),
            kind: received.kind,
            channel: received.channel,
            requestId: received.requestId,
            occurredAt: received.occurredAt.toISOString(),
            recordedAt: received.occurredAt.toISOString(),
            correlationId: received.correlationId
          }
        };
      }
    };

    const result = await provider.recordReceipt(request);
    expect(result).toMatchObject({
      ok: true,
      outcome: 'recorded',
      value: {
        subjectId: request.subjectId,
        partyId: request.partyId,
        documentCode: request.documentCode,
        versionLabel: request.versionLabel,
        locale: request.locale,
        kind: request.kind,
        channel: request.channel,
        requestId: request.requestId,
        correlationId: request.correlationId
      }
    });
  });

  it('requires one explicit identity finalizer in the v2 composition', () => {
    const participant = (participantId: string) => ({
      descriptor: {
        participantId,
        label: participantId,
        contractVersion: 2,
        dataClasses: ['party'] as const,
        operations: ['anonymize', 'rectify'] as const
      },
      inspect: async () => undefined,
      export: async () => undefined,
      restrict: async () => undefined,
      rectify: async () => undefined,
      anonymize: async () => undefined,
      redact: async () => undefined,
      placeLegalHold: async () => undefined,
      releaseLegalHold: async () => undefined
    });
    const registrations = [
      {
        participant: participant('crm') as never,
        anonymizationRole: 'identity-finalizer' as const,
        rectificationFieldCodes: []
      },
      {
        participant: participant('booking') as never,
        anonymizationRole: 'dependent' as const,
        rectificationFieldCodes: []
      }
    ] satisfies readonly DataSubjectRetentionParticipantRegistrationV2[];
    const composition =
      normalizeDataSubjectRetentionCompositionV2(registrations);
    expect(composition.finalizerParticipantId).toBe('crm');
    expect(Object.isFrozen(composition)).toBe(true);
    expect(Object.isFrozen(composition.registrations)).toBe(true);
    expect(() =>
      normalizeDataSubjectRetentionCompositionV2([
        registrations[0],
        { ...registrations[1], anonymizationRole: 'identity-finalizer' }
      ])
    ).toThrow('exactly one');
    expect(() =>
      normalizeDataSubjectRetentionCompositionV2([registrations[1]])
    ).toThrow('exactly one');

    const noAnonymize = participant('no-anonymize');
    noAnonymize.descriptor.operations = ['restrict'] as never;
    expect(() =>
      normalizeDataSubjectRetentionCompositionV2([
        {
          participant: noAnonymize as never,
          anonymizationRole: 'identity-finalizer',
          rectificationFieldCodes: []
        }
      ])
    ).toThrow('anonymize');

    const mutable = participant('mutable');
    const snapshot = normalizeDataSubjectRetentionCompositionV2([
      {
        participant: mutable as never,
        anonymizationRole: 'identity-finalizer',
        rectificationFieldCodes: ['party.name']
      }
    ]);
    mutable.descriptor.label = 'changed';
    expect(Reflect.set(mutable.descriptor.operations, 'length', 0)).toBe(true);
    expect(snapshot.participantSnapshots[0]).toMatchObject({
      participantId: 'mutable',
      label: 'mutable',
      operations: ['anonymize', 'rectify'],
      rectificationFieldCodes: ['party.name']
    });
    expect(snapshot.registrations[0].participant.descriptor).toMatchObject({
      participantId: 'mutable',
      label: 'mutable',
      operations: ['anonymize', 'rectify']
    });
    expect(Object.isFrozen(snapshot.registrations[0].participant)).toBe(true);
    expect(
      Object.isFrozen(snapshot.registrations[0].participant.descriptor)
    ).toBe(true);
    expect(Object.isFrozen(snapshot.participantSnapshots[0].operations)).toBe(
      true
    );
    expect(snapshot.rectificationFieldOwners).toEqual({
      'party.name': 'mutable'
    });
    expect(snapshot.rectificationFieldOwners['unowned.field']).toBeUndefined();
    expect(() =>
      normalizeDataSubjectRetentionCompositionV2([
        { ...registrations[0], rectificationFieldCodes: ['party.name'] },
        { ...registrations[1], rectificationFieldCodes: ['party.name'] }
      ])
    ).toThrow('ownership');

    const noRectify = participant('no-rectify');
    noRectify.descriptor.operations = ['anonymize'] as never;
    expect(() =>
      normalizeDataSubjectRetentionCompositionV2([
        {
          participant: noRectify as never,
          anonymizationRole: 'identity-finalizer',
          rectificationFieldCodes: ['party.name']
        }
      ])
    ).toThrow();

    const owner = normalizeDataSubjectRetentionCompositionV2([
      {
        participant: participant('reserved-key') as never,
        anonymizationRole: 'identity-finalizer',
        rectificationFieldCodes: ['constructor']
      }
    ]);
    expect(Object.getPrototypeOf(owner.rectificationFieldOwners)).toBeNull();
    expect(owner.rectificationFieldOwners.constructor).toBe('reserved-key');

    const ownedFieldsPerParticipant =
      Math.floor(privateDomainBounds.rectificationFields / 2) + 1;
    expect(() =>
      normalizeDataSubjectRetentionCompositionV2([
        {
          participant: participant('owner-a') as never,
          anonymizationRole: 'identity-finalizer',
          rectificationFieldCodes: Array.from(
            { length: ownedFieldsPerParticipant },
            (_, index) => `owner-a-${index}`
          )
        },
        {
          participant: participant('owner-b') as never,
          anonymizationRole: 'dependent',
          rectificationFieldCodes: Array.from(
            { length: ownedFieldsPerParticipant },
            (_, index) => `owner-b-${index}`
          )
        }
      ])
    ).toThrow();
  });

  it('preserves class participant this when normalizing methods', async () => {
    class ClassParticipant {
      descriptor = {
        participantId: 'class-participant',
        label: 'Class participant',
        contractVersion: 2,
        dataClasses: ['party'] as const,
        operations: ['anonymize'] as const
      };

      inspectCalls = 0;

      inspect() {
        this.inspectCalls += 1;
        return Promise.resolve(undefined as never);
      }

      export() {
        return Promise.resolve(undefined as never);
      }
      restrict() {
        return Promise.resolve(undefined as never);
      }
      rectify() {
        return Promise.resolve(undefined as never);
      }
      anonymize() {
        return Promise.resolve(undefined as never);
      }
      redact() {
        return Promise.resolve(undefined as never);
      }
      placeLegalHold() {
        return Promise.resolve(undefined as never);
      }
      releaseLegalHold() {
        return Promise.resolve(undefined as never);
      }
    }

    const participant = new ClassParticipant();
    const composition = normalizeDataSubjectRetentionCompositionV2([
      {
        participant: participant as never,
        anonymizationRole: 'identity-finalizer',
        rectificationFieldCodes: []
      }
    ]);
    await composition.registrations[0].participant.inspect({} as never);
    expect(participant.inspectCalls).toBe(1);
    expect(Object.isFrozen(composition.registrations[0].participant)).toBe(
      true
    );
    expect(
      Object.isFrozen(composition.registrations[0].participant.descriptor)
    ).toBe(true);
  });

  it('keeps the reviewed token carrier optional for legacy participants', async () => {
    const legacyParticipant: DataSubjectRetentionParticipantV2 = {
      descriptor: {
        participantId: 'legacy-anonymize',
        label: 'Legacy anonymize participant',
        contractVersion: 2,
        dataClasses: ['party'],
        operations: ['anonymize']
      },
      inspect: async () => undefined as never,
      export: async () => undefined as never,
      restrict: async () => undefined as never,
      rectify: async () => undefined as never,
      anonymize: async (_request, _audit) => undefined as never,
      redact: async () => undefined as never,
      placeLegalHold: async () => undefined as never,
      releaseLegalHold: async () => undefined as never
    };
    const composition = normalizeDataSubjectRetentionCompositionV2([
      {
        participant: legacyParticipant,
        anonymizationRole: 'identity-finalizer',
        rectificationFieldCodes: []
      }
    ]);

    await expect(
      composition.registrations[0].participant.anonymize(
        {} as never,
        {} as never
      )
    ).resolves.toBeUndefined();
  });

  it('routes rectification fields to frozen owners and proves exact application', () => {
    const participant = (participantId: string) => ({
      descriptor: {
        participantId,
        label: participantId,
        contractVersion: 2,
        dataClasses: ['party', 'booking'] as const,
        operations: ['rectify', 'anonymize'] as const
      },
      inspect: async () => undefined,
      export: async () => undefined,
      restrict: async () => undefined,
      rectify: async () => undefined,
      anonymize: async () => undefined,
      redact: async () => undefined,
      placeLegalHold: async () => undefined,
      releaseLegalHold: async () => undefined
    });
    const composition = normalizeDataSubjectRetentionCompositionV2([
      {
        participant: participant('booking') as never,
        anonymizationRole: 'dependent',
        rectificationFieldCodes: ['booking.guests', 'booking.note']
      },
      {
        participant: participant('crm') as never,
        anonymizationRole: 'identity-finalizer',
        rectificationFieldCodes: ['party.name']
      }
    ]);
    const identity: DataSubjectIdentityResolution = {
      requestedSubjectId: 'requested',
      canonicalSubjectId: 'canonical',
      memberSubjectIds: ['canonical', 'requested'],
      familyCommitment: 'f'.repeat(
        privateDomainBounds.familyCommitmentCharacters
      ),
      canonicalState: 'active',
      canonicalVersion: 4,
      correlationId: 'rectification-correlation'
    };
    const request: DataSubjectRetentionRectificationRequestV2 = {
      subjectId: identity.requestedSubjectId,
      requestId: 'rectification-request',
      correlationId: identity.correlationId,
      fields: [
        { fieldCode: 'party.name', value: 'Updated name' },
        { fieldCode: 'booking.note', value: { note: 'Late arrival' } },
        { fieldCode: 'booking.guests', value: 4 }
      ]
    };
    const plan = createDataSubjectRetentionRectificationDispatchPlanV2(
      composition,
      identity,
      request
    );
    const counterfeitComposition = Object.freeze({ ...composition });
    expect(Object.isFrozen(counterfeitComposition)).toBe(true);
    expect(Object.isFrozen(counterfeitComposition.registrations)).toBe(true);
    expect(Object.isFrozen(counterfeitComposition.participantSnapshots)).toBe(
      true
    );
    expect(() =>
      createDataSubjectRetentionRectificationDispatchPlanV2(
        counterfeitComposition as never,
        identity,
        request
      )
    ).toThrow('normalized');
    const planAgain = createDataSubjectRetentionRectificationDispatchPlanV2(
      composition,
      identity,
      { ...request, fields: [...request.fields].reverse() }
    );
    expect(plan).toEqual(planAgain);
    expect(plan.groups.map((group) => group.participantId)).toEqual([
      'booking',
      'crm'
    ]);
    expect(
      plan.groups[0].request.fields.map((field) => field.fieldCode)
    ).toEqual(['booking.guests', 'booking.note']);
    expect(Object.isFrozen(plan)).toBe(true);
    expect(Object.isFrozen(plan.request)).toBe(true);
    expect(plan.request).not.toHaveProperty('auditContext');
    expect(
      plan.groups.every((group) => !('auditContext' in group.request))
    ).toBe(true);
    expect(Object.isFrozen(plan.request.fields)).toBe(true);
    expect(Object.isFrozen(plan.groups)).toBe(true);

    const coverage = evaluateDataSubjectCoverage(
      ['booking', 'crm'],
      [
        {
          participantId: 'booking',
          configured: true,
          available: true,
          coveredDataClasses: ['booking'],
          supportedOperations: ['rectify'],
          blockerCodes: []
        },
        {
          participantId: 'crm',
          configured: true,
          available: true,
          coveredDataClasses: ['party'],
          supportedOperations: ['rectify'],
          blockerCodes: []
        }
      ],
      'rectify'
    );
    const evidence: DataSubjectRectificationActionEvidenceV2[] = [
      {
        participantId: 'booking',
        requestId: request.requestId,
        operation: 'rectify',
        canonicalSubjectId: identity.canonicalSubjectId,
        canonicalVersion: identity.canonicalVersion,
        familyCommitment: identity.familyCommitment,
        correlationId: identity.correlationId,
        completed: true,
        outcome: 'completed',
        blockerCodes: [],
        appliedFieldCodes: ['booking.guests', 'booking.note']
      },
      {
        participantId: 'crm',
        requestId: request.requestId,
        operation: 'rectify',
        canonicalSubjectId: identity.canonicalSubjectId,
        canonicalVersion: identity.canonicalVersion,
        familyCommitment: identity.familyCommitment,
        correlationId: identity.correlationId,
        completed: true,
        outcome: 'completed',
        blockerCodes: [],
        appliedFieldCodes: ['party.name']
      }
    ];
    const completed = evaluateDataSubjectRectificationV2(
      composition,
      identity,
      request,
      plan,
      coverage,
      evidence
    );
    expect(completed).toMatchObject({ completed: true, outcome: 'completed' });
    expect(completed.coverage.expectedParticipantIds).toEqual([
      'booking',
      'crm'
    ]);
    expect(completed.evidence[0].appliedFieldCodes).toEqual([
      'booking.guests',
      'booking.note'
    ]);

    expect(() =>
      createDataSubjectRetentionRectificationDispatchPlanV2(
        composition,
        identity,
        { ...request, fields: [] }
      )
    ).toThrow();
    expect(() =>
      createDataSubjectRetentionRectificationDispatchPlanV2(
        composition,
        identity,
        {
          ...request,
          fields: [
            ...request.fields,
            { fieldCode: 'unowned.field', value: 'x' }
          ]
        }
      )
    ).toThrow();

    const wrongOwner = evaluateDataSubjectRectificationV2(
      composition,
      identity,
      request,
      plan,
      coverage,
      [
        { ...evidence[0], appliedFieldCodes: ['party.name', 'booking.note'] },
        { ...evidence[1], appliedFieldCodes: ['booking.guests'] }
      ]
    );
    expect(wrongOwner).toMatchObject({ completed: false, outcome: 'blocked' });
    const missingField = evaluateDataSubjectRectificationV2(
      composition,
      identity,
      request,
      plan,
      coverage,
      [{ ...evidence[0], appliedFieldCodes: ['booking.guests'] }, evidence[1]]
    );
    expect(missingField).toMatchObject({
      completed: false,
      outcome: 'blocked'
    });
    const duplicateField = evaluateDataSubjectRectificationV2(
      composition,
      identity,
      request,
      plan,
      coverage,
      [
        {
          ...evidence[0],
          appliedFieldCodes: ['booking.guests', 'booking.guests']
        },
        evidence[1]
      ]
    );
    expect(duplicateField).toMatchObject({
      completed: false,
      outcome: 'blocked'
    });
    const extraField = evaluateDataSubjectRectificationV2(
      composition,
      identity,
      request,
      plan,
      coverage,
      [
        {
          ...evidence[0],
          appliedFieldCodes: ['booking.guests', 'booking.note', 'extra.field']
        },
        evidence[1]
      ]
    );
    expect(extraField).toMatchObject({ completed: false, outcome: 'blocked' });
    const wrongCoverage = evaluateDataSubjectRectificationV2(
      composition,
      identity,
      request,
      plan,
      evaluateDataSubjectCoverage(
        ['booking', 'crm', 'unrelated'],
        [
          {
            participantId: 'booking',
            configured: true,
            available: true,
            coveredDataClasses: ['booking'],
            supportedOperations: ['rectify'],
            blockerCodes: []
          },
          {
            participantId: 'crm',
            configured: true,
            available: true,
            coveredDataClasses: ['party'],
            supportedOperations: ['rectify'],
            blockerCodes: []
          },
          {
            participantId: 'unrelated',
            configured: true,
            available: true,
            coveredDataClasses: ['audit'],
            supportedOperations: ['rectify'],
            blockerCodes: []
          }
        ],
        'rectify'
      ),
      evidence
    );
    expect(wrongCoverage).toMatchObject({
      completed: false,
      outcome: 'blocked'
    });

    const fabricatedPlan = Object.freeze({
      ...plan,
      groups: Object.freeze([])
    });
    const fabricated = evaluateDataSubjectRectificationV2(
      composition,
      identity,
      request,
      fabricatedPlan as never,
      coverage,
      evidence
    );
    expect(fabricated).toMatchObject({
      completed: false,
      outcome: 'blocked',
      dispatchPlan: null
    });
  });

  it('fails closed for v2 request-id and canonical evidence mismatches', () => {
    const identity: DataSubjectIdentityResolution = {
      requestedSubjectId: 'subject-requested',
      canonicalSubjectId: 'subject-canonical',
      memberSubjectIds: ['subject-canonical', 'subject-requested'],
      familyCommitment: 'b'.repeat(
        privateDomainBounds.familyCommitmentCharacters
      ),
      canonicalState: 'active',
      canonicalVersion: 7,
      correlationId: 'correlation-v2'
    };
    const coverage = evaluateDataSubjectCoverage(
      ['crm'],
      [
        {
          participantId: 'crm',
          configured: true,
          available: true,
          coveredDataClasses: ['party'],
          supportedOperations: ['export', 'anonymize'],
          blockerCodes: []
        }
      ],
      'export'
    );
    const request: DataSubjectRetentionExportRequestV2 = {
      subjectId: identity.requestedSubjectId,
      requestId: 'retention-request-1',
      correlationId: identity.correlationId,
      maxRecords: 10,
      maxBytes: 10_000
    };
    const result: DataSubjectExportResultV2 = {
      participantId: 'crm',
      requestId: request.requestId,
      canonicalSubjectId: identity.canonicalSubjectId,
      canonicalVersion: identity.canonicalVersion,
      familyCommitment: identity.familyCommitment,
      correlationId: identity.correlationId,
      records: [
        { recordType: 'party', recordId: 'canonical', fields: { name: 'A' } }
      ],
      truncated: false,
      completed: true,
      outcome: 'completed',
      blockerCodes: []
    };
    expect(
      evaluateDataSubjectExportV2(identity, coverage, [result], request)
    ).toMatchObject({ completed: true, outcome: 'completed' });
    expect(
      evaluateDataSubjectExportV2(
        identity,
        coverage,
        [{ ...result, requestId: '' }],
        request
      )
    ).toMatchObject({ completed: false, outcome: 'blocked' });
    expect(
      evaluateDataSubjectExportV2(
        identity,
        coverage,
        [{ ...result, canonicalSubjectId: identity.requestedSubjectId }],
        request
      )
    ).toMatchObject({ completed: false, outcome: 'blocked' });
    const invalidExportRequest = evaluateDataSubjectExportV2(
      identity,
      coverage,
      [result],
      {
        ...request,
        requestId: 'x'.repeat(
          privateDomainBounds.retentionRequestIdCharacters + 1
        )
      }
    );
    expect(invalidExportRequest).toMatchObject({
      completed: false,
      outcome: 'blocked',
      requestId: ''
    });
    expect(invalidExportRequest.participantResults[0].requestId).toBe('');
  });

  it('does not complete v2 anonymization when an identity finalizer was not executed', () => {
    const identity: DataSubjectIdentityResolution = {
      requestedSubjectId: 'subject-requested',
      canonicalSubjectId: 'subject-canonical',
      memberSubjectIds: ['subject-canonical', 'subject-requested'],
      familyCommitment: 'c'.repeat(
        privateDomainBounds.familyCommitmentCharacters
      ),
      canonicalState: 'restricted',
      canonicalVersion: 9,
      correlationId: 'correlation-anonymize'
    };
    const coverage = evaluateDataSubjectCoverage(
      ['booking', 'crm'],
      [
        {
          participantId: 'booking',
          configured: true,
          available: true,
          coveredDataClasses: ['booking'],
          supportedOperations: ['anonymize'],
          blockerCodes: []
        },
        {
          participantId: 'crm',
          configured: true,
          available: true,
          coveredDataClasses: ['party'],
          supportedOperations: ['anonymize'],
          blockerCodes: []
        }
      ],
      'anonymize'
    );
    const evidence: DataSubjectActionEvidenceV2 = {
      participantId: 'booking',
      requestId: 'request-anonymize',
      operation: 'anonymize',
      canonicalSubjectId: identity.canonicalSubjectId,
      canonicalVersion: identity.canonicalVersion,
      familyCommitment: identity.familyCommitment,
      correlationId: identity.correlationId,
      completed: true,
      outcome: 'completed',
      blockerCodes: []
    };
    const result = evaluateDataSubjectOperationV2(
      'anonymize',
      identity,
      coverage,
      [evidence],
      {
        subjectId: identity.requestedSubjectId,
        requestId: evidence.requestId,
        correlationId: identity.correlationId,
        retainEvidence: false
      },
      ['crm']
    );
    expect(result.completed).toBe(false);
    expect(result.outcome).toBe('unavailable');
    expect(result.unexecutedParticipantIds).toEqual(['crm']);
    expect(result.identityResolution?.canonicalSubjectId).toBe(
      identity.canonicalSubjectId
    );

    const completeEvidence: DataSubjectActionEvidenceV2 = {
      ...evidence,
      participantId: 'crm'
    };
    const operationRequest = {
      subjectId: identity.requestedSubjectId,
      requestId: evidence.requestId,
      correlationId: identity.correlationId,
      retainEvidence: false
    };
    expect(
      evaluateDataSubjectOperationV2(
        'anonymize',
        identity,
        evaluateDataSubjectCoverage(
          ['crm'],
          [
            {
              participantId: 'crm',
              configured: true,
              available: true,
              coveredDataClasses: ['party'],
              supportedOperations: ['anonymize'],
              blockerCodes: []
            }
          ],
          'anonymize'
        ),
        [completeEvidence],
        operationRequest
      )
    ).toMatchObject({ completed: true, outcome: 'completed' });
    expect(
      evaluateDataSubjectOperationV2(
        'anonymize',
        identity,
        evaluateDataSubjectCoverage(
          ['crm'],
          [
            {
              participantId: 'crm',
              configured: true,
              available: true,
              coveredDataClasses: ['party'],
              supportedOperations: ['anonymize'],
              blockerCodes: []
            }
          ],
          'anonymize'
        ),
        [completeEvidence],
        { ...operationRequest, correlationId: 'wrong-correlation' }
      )
    ).toMatchObject({ completed: false, outcome: 'blocked' });
  });

  it('validates operation-specific requests and sanitizes provider diagnostics', () => {
    const identity: DataSubjectIdentityResolution = {
      requestedSubjectId: 'subject-requested',
      canonicalSubjectId: 'subject-canonical',
      memberSubjectIds: ['subject-canonical', 'subject-requested'],
      familyCommitment: 'd'.repeat(
        privateDomainBounds.familyCommitmentCharacters
      ),
      canonicalState: 'restricted',
      canonicalVersion: 11,
      correlationId: 'correlation-request-validation'
    };
    const coverage = evaluateDataSubjectCoverage(
      ['crm'],
      [
        {
          participantId: 'crm',
          configured: true,
          available: true,
          coveredDataClasses: ['party'],
          supportedOperations: ['rectify', 'anonymize'],
          blockerCodes: []
        }
      ],
      'rectify'
    );
    const composition = normalizeDataSubjectRetentionCompositionV2([
      {
        participant: {
          descriptor: {
            participantId: 'crm',
            label: 'crm',
            contractVersion: 2,
            dataClasses: ['party'],
            operations: ['rectify', 'anonymize']
          },
          inspect: async () => undefined,
          export: async () => undefined,
          restrict: async () => undefined,
          rectify: async () => undefined,
          anonymize: async () => undefined,
          redact: async () => undefined,
          placeLegalHold: async () => undefined,
          releaseLegalHold: async () => undefined
        } as never,
        anonymizationRole: 'identity-finalizer',
        rectificationFieldCodes: ['party.name']
      }
    ]);
    const evidence: DataSubjectRectificationActionEvidenceV2 = {
      participantId: 'crm',
      requestId: 'request-1',
      operation: 'rectify',
      canonicalSubjectId: identity.canonicalSubjectId,
      canonicalVersion: identity.canonicalVersion,
      familyCommitment: identity.familyCommitment,
      correlationId: identity.correlationId,
      completed: true,
      outcome: 'completed',
      blockerCodes: [],
      appliedFieldCodes: ['party.name']
    };
    const rectifyRequest: DataSubjectRetentionRectificationRequestV2 = {
      subjectId: identity.requestedSubjectId,
      requestId: evidence.requestId,
      correlationId: identity.correlationId,
      fields: [{ fieldCode: 'party.name', value: 'Updated' }]
    };
    const plan = createDataSubjectRetentionRectificationDispatchPlanV2(
      composition,
      identity,
      rectifyRequest
    );
    const evaluateRectification = (
      request: DataSubjectRetentionRectificationRequestV2,
      results: readonly DataSubjectRectificationActionEvidenceV2[] = [evidence]
    ) =>
      evaluateDataSubjectRectificationV2(
        composition,
        identity,
        request,
        plan,
        coverage,
        results
      );
    expect(
      evaluateRectification({
        ...rectifyRequest,
        expectedCanonicalVersion: identity.canonicalVersion - 1
      })
    ).toMatchObject({ completed: false, outcome: 'blocked' });
    expect(
      evaluateRectification({
        ...rectifyRequest,
        fields: [
          { fieldCode: 'party.name', value: 'A' },
          { fieldCode: 'party.name', value: 'B' }
        ]
      })
    ).toMatchObject({ completed: false, outcome: 'blocked' });
    expect(
      evaluateRectification({
        ...rectifyRequest,
        fields: [{ fieldCode: 'Not Stable', value: 'A' }]
      })
    ).toMatchObject({ completed: false, outcome: 'blocked' });
    expect(
      evaluateRectification({
        ...rectifyRequest,
        fields: Array.from(
          { length: privateDomainBounds.rectificationFields + 1 },
          (_, index) => ({ fieldCode: `party.field${index}`, value: 'A' })
        )
      })
    ).toMatchObject({ completed: false, outcome: 'blocked' });
    expect(
      evaluateDataSubjectOperationV2(
        'anonymize',
        identity,
        evaluateDataSubjectCoverage(
          ['crm'],
          [
            {
              participantId: 'crm',
              configured: true,
              available: true,
              coveredDataClasses: ['party'],
              supportedOperations: ['anonymize'],
              blockerCodes: []
            }
          ],
          'anonymize'
        ),
        [{ ...evidence, operation: 'anonymize' }],
        {
          subjectId: identity.requestedSubjectId,
          requestId: evidence.requestId,
          correlationId: identity.correlationId,
          retainEvidence: 'yes' as never
        }
      )
    ).toMatchObject({ completed: false, outcome: 'blocked' });

    const tooLongRequestId = 'r'.repeat(
      privateDomainBounds.retentionRequestIdCharacters + 1
    );
    const invalidIdResult = evaluateRectification({
      ...rectifyRequest,
      requestId: tooLongRequestId
    });
    expect(invalidIdResult.completed).toBe(false);
    expect(invalidIdResult.requestId).toBe('');
    expect(invalidIdResult.evidence[0].requestId).toBe('');

    const arbitraryBlocker = evaluateRectification(rectifyRequest, [
      { ...evidence, blockerCodes: ['raw-pii: Alice@example.test'] as never }
    ]);
    expect(arbitraryBlocker.completed).toBe(false);
    expect(arbitraryBlocker.evidence[0].blockerCodes).toEqual(['validation']);
  });

  it('binds inspection to the outer requested subject and survives malformed cyclic exports', () => {
    const identity: DataSubjectIdentityResolution = {
      requestedSubjectId: 'subject-requested',
      canonicalSubjectId: 'subject-canonical',
      memberSubjectIds: ['subject-canonical', 'subject-requested'],
      familyCommitment: 'e'.repeat(
        privateDomainBounds.familyCommitmentCharacters
      ),
      canonicalState: 'active',
      canonicalVersion: 2,
      correlationId: 'correlation-inspect'
    };
    const coverage = evaluateDataSubjectCoverage(
      ['crm'],
      [
        {
          participantId: 'crm',
          configured: true,
          available: true,
          coveredDataClasses: ['party'],
          supportedOperations: ['export'],
          blockerCodes: []
        }
      ],
      'export'
    );
    const inspection: DataSubjectInspectionV2 = {
      participantId: 'crm',
      canonicalSubjectId: identity.canonicalSubjectId,
      canonicalVersion: identity.canonicalVersion,
      familyCommitment: identity.familyCommitment,
      correlationId: identity.correlationId,
      available: true,
      subjectExists: true,
      restricted: false,
      legalHold: false,
      blockerCodes: []
    };
    expect(
      evaluateDataSubjectInspectionV2(
        identity,
        { subjectId: 'wrong-subject', correlationId: identity.correlationId },
        'export',
        coverage,
        [inspection]
      )
    ).toMatchObject({ completed: false, outcome: 'blocked' });
    expect(
      evaluateDataSubjectInspectionV2(
        identity,
        {
          subjectId: identity.requestedSubjectId,
          correlationId: 'wrong-correlation'
        },
        'export',
        coverage,
        [inspection]
      )
    ).toMatchObject({ completed: false, outcome: 'blocked' });

    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const exportResult: DataSubjectExportResultV2 = {
      participantId: 'crm',
      requestId: 'export-request',
      canonicalSubjectId: identity.canonicalSubjectId,
      canonicalVersion: identity.canonicalVersion,
      familyCommitment: identity.familyCommitment,
      correlationId: identity.correlationId,
      records: [
        {
          recordType: 'party',
          recordId: 'party-1',
          fields: { cyclic } as never
        }
      ],
      truncated: false,
      completed: true,
      outcome: 'completed',
      blockerCodes: []
    };
    const exportResultAggregate = evaluateDataSubjectExportV2(
      identity,
      coverage,
      [exportResult],
      {
        subjectId: identity.requestedSubjectId,
        requestId: exportResult.requestId,
        correlationId: identity.correlationId,
        maxRecords: 10,
        maxBytes: 10_000
      }
    );
    expect(exportResultAggregate).toMatchObject({
      completed: false,
      outcome: 'blocked'
    });
    expect(exportResultAggregate.participantResults[0].records).toEqual([]);
    expect(
      evaluateDataSubjectExportV2(identity, coverage, null as never, {
        subjectId: identity.requestedSubjectId,
        requestId: exportResult.requestId,
        correlationId: identity.correlationId,
        maxRecords: 10,
        maxBytes: 10_000
      })
    ).toMatchObject({ completed: false, outcome: 'unavailable' });
  });

  it('keeps identity-family resolution typed, complete, and non-PII on failure', async () => {
    const identityProvider: DataSubjectIdentityResolver = {
      async resolveIdentityFamily(request) {
        if (request.subjectId === 'missing') {
          return {
            ok: false,
            error: {
              code: 'not-found',
              retryable: false,
              correlationId: request.correlationId
            }
          };
        }
        if (request.subjectId === 'broken') {
          return {
            ok: false,
            error: {
              code: 'topology-conflict',
              retryable: false,
              correlationId: request.correlationId
            }
          };
        }
        return {
          ok: true,
          value: {
            requestedSubjectId: request.subjectId,
            canonicalSubjectId: 'subject-1',
            memberSubjectIds: ['subject-1', 'subject-2'],
            familyCommitment: 'a'.repeat(
              privateDomainBounds.familyCommitmentCharacters
            ),
            canonicalState: 'active',
            canonicalVersion: 3,
            correlationId: request.correlationId
          }
        };
      }
    };

    const resolved = await identityProvider.resolveIdentityFamily({
      subjectId: 'subject-2',
      correlationId: 'correlation-identity',
      maxFamilyMembers: privateDomainBounds.identityFamilyMembers,
      maxRedirectDepth: privateDomainBounds.identityRedirectDepth
    });
    expect(resolved).toEqual({
      ok: true,
      value: {
        requestedSubjectId: 'subject-2',
        canonicalSubjectId: 'subject-1',
        memberSubjectIds: ['subject-1', 'subject-2'],
        familyCommitment: 'a'.repeat(
          privateDomainBounds.familyCommitmentCharacters
        ),
        canonicalState: 'active',
        canonicalVersion: 3,
        correlationId: 'correlation-identity'
      }
    });
    if (resolved.ok) {
      expect(new Set(resolved.value.memberSubjectIds).size).toBe(
        resolved.value.memberSubjectIds.length
      );
      expect(resolved.value.memberSubjectIds).toEqual(
        [...resolved.value.memberSubjectIds].sort()
      );
      expect(resolved.value.memberSubjectIds).toContain(
        resolved.value.requestedSubjectId
      );
      expect(resolved.value.memberSubjectIds).toContain(
        resolved.value.canonicalSubjectId
      );
      expect(resolved.value.familyCommitment).toMatch(/^[0-9a-f]{64}$/);
    }

    const notFound = await identityProvider.resolveIdentityFamily({
      subjectId: 'missing',
      correlationId: 'correlation-missing'
    });
    expect(notFound).toEqual({
      ok: false,
      error: {
        code: 'not-found',
        retryable: false,
        correlationId: 'correlation-missing'
      }
    });
    if (!notFound.ok) {
      expect(notFound.error).not.toHaveProperty('subjectId');
      expect(notFound.error).not.toHaveProperty('memberSubjectIds');
    }

    const topologyFailure = await identityProvider.resolveIdentityFamily({
      subjectId: 'broken',
      correlationId: 'correlation-broken'
    });
    expect(topologyFailure).toEqual({
      ok: false,
      error: {
        code: 'topology-conflict',
        retryable: false,
        correlationId: 'correlation-broken'
      }
    });
  });

  it('fails closed for unknown, unavailable, and blocked configured participants', () => {
    const missing = evaluateDataSubjectCoverage(
      ['crm', 'booking'],
      [
        {
          participantId: 'crm',
          configured: true,
          available: true,
          coveredDataClasses: ['party'],
          supportedOperations: ['anonymize'],
          blockerCodes: []
        }
      ],
      'anonymize'
    );
    expect(missing.complete).toBe(false);
    expect(missing.missingParticipantIds).toEqual(['booking']);

    const unavailable = evaluateDataSubjectCoverage(
      ['crm'],
      [
        {
          participantId: 'crm',
          configured: true,
          available: false,
          coveredDataClasses: ['party'],
          supportedOperations: ['anonymize'],
          blockerCodes: ['participant-unavailable']
        }
      ],
      'anonymize'
    );
    expect(unavailable.complete).toBe(false);
    expect(unavailable.unavailableParticipantIds).toEqual(['crm']);

    const empty = evaluateDataSubjectCoverage([], [], 'anonymize');
    expect(empty.complete).toBe(false);

    const unknown = evaluateDataSubjectCoverage(
      ['crm'],
      [
        {
          participantId: 'payments',
          configured: true,
          available: true,
          coveredDataClasses: ['invoice'],
          supportedOperations: ['anonymize'],
          blockerCodes: []
        }
      ],
      'anonymize'
    );
    expect(unknown.complete).toBe(false);
    expect(unknown.unexpectedParticipantIds).toEqual(['payments']);

    const blocked = evaluateDataSubjectCoverage(
      ['crm'],
      [
        {
          participantId: 'crm',
          configured: true,
          available: true,
          coveredDataClasses: ['party'],
          supportedOperations: ['anonymize'],
          blockerCodes: ['validation']
        }
      ],
      'anonymize'
    );
    expect(blocked.complete).toBe(false);
    expect(blocked.blockedParticipantIds).toEqual(['crm']);
    expect(Object.isFrozen(blocked)).toBe(true);
    expect(Object.isFrozen(blocked.expectedParticipantIds)).toBe(true);

    const duplicateConfiguration = evaluateDataSubjectCoverage(
      ['crm', 'crm'],
      [
        {
          participantId: 'crm',
          configured: true,
          available: true,
          coveredDataClasses: ['party'],
          supportedOperations: ['anonymize'],
          blockerCodes: []
        }
      ],
      'anonymize'
    );
    expect(duplicateConfiguration.complete).toBe(false);
    expect(duplicateConfiguration.duplicateParticipantIds).toEqual(['crm']);

    const unknownFootprint = evaluateDataSubjectCoverage(
      ['crm'],
      [
        {
          participantId: 'crm',
          configured: true,
          available: true,
          coveredDataClasses: [],
          supportedOperations: ['anonymize'],
          blockerCodes: []
        }
      ],
      'anonymize'
    );
    expect(unknownFootprint.complete).toBe(false);
    expect(unknownFootprint.uncoveredParticipantIds).toEqual(['crm']);
  });

  it('cannot report anonymization complete with incomplete coverage', () => {
    const coverage = evaluateDataSubjectCoverage(
      ['crm', 'booking'],
      [
        {
          participantId: 'crm',
          configured: true,
          available: true,
          coveredDataClasses: ['party'],
          supportedOperations: ['anonymize'],
          blockerCodes: []
        }
      ],
      'anonymize'
    );
    const result = evaluateDataSubjectOperation(
      'anonymize',
      coverage,
      [
        {
          participantId: 'crm',
          operation: 'anonymize',
          completed: true,
          outcome: 'completed',
          correlationId: 'correlation-1',
          blockerCodes: []
        }
      ],
      'correlation-1'
    );
    expect(result.completed).toBe(false);
    expect(result.outcome).toBe('unavailable');
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.evidence)).toBe(true);
  });

  it('requires exactly one matching participant result before completing an operation', () => {
    const coverage = evaluateDataSubjectCoverage(
      ['booking', 'crm'],
      [
        {
          participantId: 'booking',
          configured: true,
          available: true,
          coveredDataClasses: ['booking'],
          supportedOperations: ['anonymize'],
          blockerCodes: []
        },
        {
          participantId: 'crm',
          configured: true,
          available: true,
          coveredDataClasses: ['party'],
          supportedOperations: ['anonymize'],
          blockerCodes: []
        }
      ],
      'anonymize'
    );
    const crmEvidence = {
      participantId: 'crm',
      operation: 'anonymize' as const,
      completed: true,
      outcome: 'completed' as const,
      correlationId: 'correlation-1',
      blockerCodes: []
    };

    expect(
      evaluateDataSubjectOperation(
        'anonymize',
        coverage,
        [crmEvidence],
        'correlation-1'
      )
    ).toMatchObject({ completed: false, outcome: 'unavailable' });

    expect(
      evaluateDataSubjectOperation(
        'anonymize',
        coverage,
        [crmEvidence, crmEvidence],
        'correlation-1'
      )
    ).toMatchObject({ completed: false, outcome: 'unavailable' });

    expect(
      evaluateDataSubjectOperation(
        'anonymize',
        coverage,
        [
          { ...crmEvidence, participantId: 'booking', operation: 'restrict' },
          crmEvidence
        ],
        'correlation-1'
      )
    ).toMatchObject({ completed: false, outcome: 'blocked' });

    expect(
      evaluateDataSubjectOperation(
        'anonymize',
        coverage,
        [{ ...crmEvidence, participantId: 'booking' }, crmEvidence],
        'correlation-1'
      )
    ).toMatchObject({ completed: true, outcome: 'completed' });

    const forgedEmptyCoverage = {
      ...coverage,
      complete: true,
      expectedParticipantIds: []
    };
    expect(
      evaluateDataSubjectOperation(
        'anonymize',
        forgedEmptyCoverage,
        [],
        'correlation-1'
      )
    ).toMatchObject({ completed: false });
  });

  it('fails export closed for missing, duplicate, unbounded, or uncorrelated participant results', () => {
    const coverage = evaluateDataSubjectCoverage(
      ['crm'],
      [
        {
          participantId: 'crm',
          configured: true,
          available: true,
          coveredDataClasses: ['party'],
          supportedOperations: ['export'],
          blockerCodes: []
        }
      ],
      'export'
    );
    const request = {
      subjectId: 'subject-1',
      correlationId: 'correlation-1',
      maxRecords: 10,
      maxBytes: 10_000
    };
    const result = {
      participantId: 'crm',
      subjectId: 'subject-1',
      records: [
        { recordType: 'party', recordId: 'party-1', fields: { name: 'A' } }
      ],
      truncated: false,
      completed: true,
      outcome: 'completed' as const,
      blockerCodes: [],
      correlationId: 'correlation-1'
    };

    expect(evaluateDataSubjectExport(coverage, [], request)).toMatchObject({
      completed: false,
      outcome: 'unavailable'
    });
    expect(
      evaluateDataSubjectExport(coverage, [result, result], request).completed
    ).toBe(false);
    expect(
      evaluateDataSubjectExport(
        coverage,
        [{ ...result, correlationId: 'wrong' }],
        request
      ).completed
    ).toBe(false);
    expect(
      evaluateDataSubjectExport(
        coverage,
        [
          {
            ...result,
            records: [
              {
                recordType: 'party',
                recordId: 'party-1',
                fields: {
                  name: 'x'.repeat(
                    privateDomainBounds.exportJsonStringCharacters + 1
                  )
                }
              }
            ]
          }
        ],
        request
      ).completed
    ).toBe(false);
    expect(
      evaluateDataSubjectExport(coverage, [result], request)
    ).toMatchObject({
      completed: true,
      outcome: 'completed'
    });
    const forgedEmptyCoverage = {
      ...coverage,
      complete: true,
      expectedParticipantIds: []
    };
    expect(
      evaluateDataSubjectExport(forgedEmptyCoverage, [], request)
    ).toMatchObject({ completed: false });
  });

  it('keeps the capability contracts provider-neutral and type-only at runtime', () => {
    const directoryProvider: PartyDirectoryContract = {
      async resolveCanonicalParty(request) {
        return {
          ok: true,
          value: {
            status: 'canonical',
            requestedPartyId: request.partyId,
            canonicalPartyId: request.partyId,
            version: 1,
            correlationId: request.correlationId
          }
        };
      },
      async readPartySnapshot() {
        return { ok: true, value: null };
      },
      async findCandidates() {
        return { ok: true, value: [] };
      },
      async upsertBySourceKey(request) {
        return {
          ok: true,
          value: {
            outcome: 'unchanged',
            partyId: 'party-1',
            version: 1,
            source: request.source,
            sourceKey: request.sourceKey,
            correlationId: request.correlationId
          }
        };
      }
    };
    const retentionCoordinator: DataSubjectRetentionCoordinator = {
      async discoverParticipants() {
        return [];
      },
      async inspect(_subject, operation) {
        return evaluateDataSubjectCoverage(['crm'], [], operation);
      },
      async export(request) {
        return {
          completed: false,
          outcome: 'unavailable',
          correlationId: request.correlationId,
          coverage: evaluateDataSubjectCoverage(['crm'], [], 'export'),
          participantResults: []
        };
      },
      async restrict() {
        return evaluateDataSubjectOperation(
          'restrict',
          evaluateDataSubjectCoverage(['crm'], [], 'restrict'),
          [],
          'correlation-1'
        );
      },
      async rectify() {
        return evaluateDataSubjectOperation(
          'rectify',
          evaluateDataSubjectCoverage(['crm'], [], 'rectify'),
          [],
          'correlation-1'
        );
      },
      async anonymize() {
        return evaluateDataSubjectOperation(
          'anonymize',
          evaluateDataSubjectCoverage(['crm'], [], 'anonymize'),
          [],
          'correlation-1'
        );
      },
      async redact() {
        return evaluateDataSubjectOperation(
          'redact',
          evaluateDataSubjectCoverage(['crm'], [], 'redact'),
          [],
          'correlation-1'
        );
      },
      async placeLegalHold() {
        return evaluateDataSubjectOperation(
          'place-legal-hold',
          evaluateDataSubjectCoverage(['crm'], [], 'place-legal-hold'),
          [],
          'correlation-1'
        );
      },
      async releaseLegalHold() {
        return evaluateDataSubjectOperation(
          'release-legal-hold',
          evaluateDataSubjectCoverage(['crm'], [], 'release-legal-hold'),
          [],
          'correlation-1'
        );
      }
    };
    expect(directoryProvider).toBeDefined();
    expect(retentionCoordinator).toBeDefined();
  });

  it('contains no server-only imports in the browser-safe contract module', () => {
    const source = readFileSync(
      new URL('../../packages/domain-contracts/src/index.ts', import.meta.url),
      'utf8'
    );
    expect(source).not.toMatch(
      /from ['"][^'"]*(?:server|drizzle|sveltekit)[^'"]*['"]/i
    );
    expect(source).not.toMatch(/from ['"][^'"]*(?:sdk|credential)[^'"]*['"]/i);
  });
});
