import { describe, expect, it, vi } from 'vitest';

import { withAmbientTransaction } from '@carlinacms/sveltekit/server/db/ambient-transaction';
import type { DataSubjectIdentityResolution } from '@carlinacms/core/data-subject-retention';
import { privateDomainBounds } from '@carlinacms/domain-contracts';
import { createConsentCatalogueRepository } from '@carlinacms/module-consent/server/catalogue-repository';
import { createConsentEvidenceRepository } from '@carlinacms/module-consent/server/evidence-repository';
import { createConsentPrivacyRepository } from '@carlinacms/module-consent/server/privacy-repository';
import type { ConsentDatabase } from '@carlinacms/module-consent/server/database';

/**
 * Pins the Consent transaction loops: three attempts for a transient failure,
 * no retry for any other failure, and a single attempt on the catalogue path
 * while an ambient idempotency-envelope transaction owns the connection.
 */

const deadlock = { code: 'ER_LOCK_DEADLOCK', errno: 1213 };
const constraint = { code: 'ER_NO_REFERENCED_ROW', errno: 1451 };

const identity: DataSubjectIdentityResolution = {
  requestedSubjectId: 'subject-1',
  canonicalSubjectId: 'subject-1',
  memberSubjectIds: Object.freeze(['subject-1']),
  familyCommitment: 'a'.repeat(privateDomainBounds.familyCommitmentCharacters),
  canonicalState: 'active',
  canonicalVersion: 3,
  correlationId: 'consent-correlation'
};

function database(transaction: (work: () => unknown) => Promise<unknown>) {
  return { transaction } as unknown as ConsentDatabase;
}

describe('Consent transaction retry', () => {
  it('makes three catalogue attempts and returns the third result', async () => {
    const transaction = vi
      .fn()
      .mockRejectedValueOnce(deadlock)
      .mockRejectedValueOnce(deadlock)
      .mockResolvedValueOnce({ id: 'doc-1' });
    const repository = createConsentCatalogueRepository({
      database: database(transaction)
    });
    await expect(
      repository.writeDocument({
        id: 'doc-1',
        code: 'privacy-notice' as never,
        kind: 'privacy-notice',
        enabled: true
      })
    ).resolves.toEqual({ id: 'doc-1' });
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it('does not retry a catalogue constraint failure', async () => {
    const transaction = vi.fn(async () => {
      throw constraint;
    });
    const repository = createConsentCatalogueRepository({
      database: database(transaction)
    });
    await expect(
      repository.writeDocument({
        id: 'doc-1',
        code: 'privacy-notice' as never,
        kind: 'privacy-notice',
        enabled: true
      })
    ).rejects.toBe(constraint);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('runs one catalogue attempt inside the idempotency envelope transaction', async () => {
    const transaction = vi.fn(async () => {
      throw deadlock;
    });
    const ambient = vi.fn(async () => {
      throw deadlock;
    });
    const repository = createConsentCatalogueRepository({
      database: database(transaction)
    });
    await expect(
      withAmbientTransaction({ transaction: ambient } as never, () =>
        repository.writeDocument({
          id: 'doc-1',
          code: 'privacy-notice' as never,
          kind: 'privacy-notice',
          enabled: true
        })
      )
    ).rejects.toBe(deadlock);
    expect(ambient).toHaveBeenCalledTimes(1);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('makes three evidence attempts and stops on a constraint failure', async () => {
    const retried = vi
      .fn()
      .mockRejectedValueOnce(deadlock)
      .mockRejectedValueOnce(deadlock)
      .mockResolvedValueOnce({ outcome: 'created' });
    const evidence = createConsentEvidenceRepository({
      database: database(retried)
    });
    await expect(
      evidence.bindSubject({
        subjectId: 'subject-1',
        partyId: 'party-1',
        expectedLockVersion: 1
      })
    ).resolves.toEqual({ outcome: 'created' });
    expect(retried).toHaveBeenCalledTimes(3);

    const stopped = vi.fn(async () => {
      throw constraint;
    });
    const failing = createConsentEvidenceRepository({
      database: database(stopped)
    });
    await expect(
      failing.bindSubject({
        subjectId: 'subject-1',
        partyId: 'party-1',
        expectedLockVersion: 1
      })
    ).rejects.toBe(constraint);
    expect(stopped).toHaveBeenCalledTimes(1);
  });

  it('makes three privacy inspection attempts and one for a constraint failure', async () => {
    const retried = vi.fn(async () => {
      throw deadlock;
    });
    const privacy = createConsentPrivacyRepository({
      database: database(retried),
      legalHoldReasonCode: 'legal-hold' as never
    });
    await expect(privacy.inspect(identity)).resolves.toMatchObject({
      available: false,
      blockerCodes: ['participant-unavailable']
    });
    expect(retried).toHaveBeenCalledTimes(3);

    const stopped = vi.fn(async () => {
      throw constraint;
    });
    const failing = createConsentPrivacyRepository({
      database: database(stopped),
      legalHoldReasonCode: 'legal-hold' as never
    });
    await expect(failing.inspect(identity)).resolves.toMatchObject({
      available: false
    });
    expect(stopped).toHaveBeenCalledTimes(1);
  });
});
