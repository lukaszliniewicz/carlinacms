import { describe, expect, it, vi } from 'vitest';
import {
  CRM_MERGE_MAX_ACTIVE_RELATIONSHIPS,
  type CrmMergePlan,
  type CrmMergeRepository
} from '@carlinacms/module-crm/server/merge-contracts';
import { createCrmMergeService } from '@carlinacms/module-crm/server/merge-service';
import { normalizeContact } from '@carlinacms/module-crm/server/normalizers';
import {
  createCrmMergeRepository,
  crmMergeHasActiveLegalHold,
  crmMergeRelationshipParticipantIds,
  digestCrmMergePlanFingerprint,
  isCrmMergeRequestReplay,
  decideCrmMergeRelationships,
  selectCrmMergeContactIds
} from '@carlinacms/module-crm/server/merge-repository';

const plan: CrmMergePlan = {
  survivorPartyId: 'party-survivor',
  loserPartyId: 'party-loser',
  survivorVersion: 2,
  loserVersion: 3,
  kind: 'person',
  counts: {
    names: 2,
    contacts: 2,
    addresses: 1,
    sources: 2,
    tags: 1,
    activeOutgoingRelationships: 0,
    activeRelationships: 0,
    relationshipParticipants: 2,
    interactions: 1
  },
  fingerprint: 'c'.repeat(64)
};

function repository(): CrmMergeRepository {
  return {
    previewPlan: vi.fn(async () => plan),
    issueReview: vi.fn(async () => ({ outcome: 'issued' as const })),
    apply: vi.fn<CrmMergeRepository['apply']>(async () => ({
      outcome: 'merged',
      survivorPartyId: plan.survivorPartyId,
      version: 3
    }))
  };
}

const actor = {
  userId: 'staff-1',
  ipAddress: '127.0.0.1',
  surface: 'admin' as const
};

describe('CRM merge service', () => {
  it('uses a bounded active-relationship envelope with one overflow sentinel row', () => {
    expect(CRM_MERGE_MAX_ACTIVE_RELATIONSHIPS).toBe(128);
    expect(CRM_MERGE_MAX_ACTIVE_RELATIONSHIPS + 1).toBe(129);
  });

  it('keeps the database runtime behind a server-only repository factory', () => {
    expect(createCrmMergeRepository).toEqual(expect.any(Function));
  });

  it('blocks only active legal holds when evaluating a merge family', () => {
    expect(
      crmMergeHasActiveLegalHold([{ active: false }, { active: false }])
    ).toBe(false);
    expect(
      crmMergeHasActiveLegalHold([{ active: false }, { active: true }])
    ).toBe(true);
  });

  it('preserves a survivor contact over an exact loser duplicate, then uses verified/id tie-breaks', () => {
    expect(
      selectCrmMergeContactIds(
        [
          {
            id: 'l-unverified',
            partyId: 'loser',
            kind: 'email',
            value: 'same@example.test',
            canonicalValue: 'same@example.test',
            verifiedAt: null
          },
          {
            id: 's-existing',
            partyId: 'survivor',
            kind: 'email',
            value: 'same@example.test',
            canonicalValue: 'same@example.test',
            verifiedAt: null
          },
          {
            id: 'z',
            partyId: 'loser',
            kind: 'phone',
            value: '+481234',
            canonicalValue: '+481234',
            verifiedAt: null
          },
          {
            id: 'a',
            partyId: 'loser',
            kind: 'phone',
            value: '+481234',
            canonicalValue: '+481234',
            verifiedAt: new Date()
          }
        ],
        'survivor'
      )
    ).toEqual(['s-existing', 'a']);
  });
  it('deduplicates national-format phone and equivalent email identities by the directory canonical form, not rotated lookup keys', () => {
    const nationalPhone = normalizeContact(
      { kind: 'phone', value: '12 345 67 89' },
      'PL',
      0
    );
    const e164Phone = normalizeContact(
      { kind: 'phone', value: '+48 12 345 67 89' },
      'PL',
      1
    );
    const upperDomainEmail = normalizeContact(
      { kind: 'email', value: 'person@EXAMPLE.test' },
      'PL',
      2
    );
    const lowerDomainEmail = normalizeContact(
      { kind: 'email', value: 'person@example.test' },
      'PL',
      3
    );
    expect(nationalPhone.canonicalValue).toBe(e164Phone.canonicalValue);
    expect(upperDomainEmail.canonicalValue).toBe(
      lowerDomainEmail.canonicalValue
    );
    const contacts = [
      {
        id: 'survivor-phone',
        partyId: 'survivor',
        kind: 'phone' as const,
        value: nationalPhone.value,
        canonicalValue: nationalPhone.canonicalValue,
        lookupKey: 'rotated-v2',
        verifiedAt: null
      },
      {
        id: 'loser-phone',
        partyId: 'loser',
        kind: 'phone' as const,
        value: e164Phone.value,
        canonicalValue: e164Phone.canonicalValue,
        lookupKey: 'rotated-v1',
        verifiedAt: new Date()
      },
      {
        id: 'survivor-email',
        partyId: 'survivor',
        kind: 'email' as const,
        value: upperDomainEmail.value,
        canonicalValue: upperDomainEmail.canonicalValue,
        lookupKey: 'rotated-email-v2',
        verifiedAt: null
      },
      {
        id: 'loser-email',
        partyId: 'loser',
        kind: 'email' as const,
        value: lowerDomainEmail.value,
        canonicalValue: lowerDomainEmail.canonicalValue,
        lookupKey: 'rotated-email-v1',
        verifiedAt: new Date()
      }
    ] satisfies (Parameters<typeof selectCrmMergeContactIds>[0][number] & {
      readonly lookupKey: string;
    })[];
    expect(selectCrmMergeContactIds(contacts, 'survivor')).toEqual([
      'survivor-email',
      'survivor-phone'
    ]);
  });
  it('returns only a digest, never protected lookup material, in the preview plan', async () => {
    const protectedLookup = 'protected-contact-lookup-material';
    const repo = repository();
    const privatePlan = {
      ...plan,
      fingerprint: digestCrmMergePlanFingerprint([
        `c:contact-id:party-id:version:${protectedLookup}`,
        'r:relationship-id:party-id:target-id:type:version'
      ])
    };
    (repo.previewPlan as ReturnType<typeof vi.fn>).mockResolvedValue(
      privatePlan
    );
    const service = createCrmMergeService({
      repository: repo,
      tokenProvider: { next: () => 'raw-review-token' },
      hashProvider: { hash: () => 'a'.repeat(64) }
    });
    const result = await service.preview(
      {
        survivorPartyId: 'party-survivor',
        loserPartyId: 'party-loser',
        requestId: 'prepare-private'
      },
      actor
    );
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.data.plan.fingerprint).toMatch(/^[a-f0-9]{64}$/u);
    expect(JSON.stringify(result.data.plan)).not.toContain(protectedLookup);
    expect(JSON.stringify(result.data.plan)).not.toContain('relationship-id');
  });
  it('preserves an existing survivor link and deactivates the colliding loser rewrite', () => {
    const rows = [
      {
        id: 'survivor-existing',
        sourcePartyId: 'survivor',
        targetPartyId: 'target',
        relationType: 'member',
        active: true
      },
      {
        id: 'loser-collision',
        sourcePartyId: 'loser',
        targetPartyId: 'target',
        relationType: 'member',
        active: true
      },
      {
        id: 'loser-self',
        sourcePartyId: 'survivor',
        targetPartyId: 'loser',
        relationType: 'member',
        active: true
      }
    ] as never;
    const states = new Map([
      ['survivor', 'active'],
      ['loser', 'active'],
      ['target', 'active']
    ] as const);
    const decisions = new Map(
      decideCrmMergeRelationships(rows, 'survivor', 'loser', states).map(
        (row) => [row.id, row]
      )
    );
    expect(decisions.get('survivor-existing')).toMatchObject({
      active: true,
      changed: false
    });
    expect(decisions.get('loser-collision')).toMatchObject({
      active: false,
      changed: true
    });
    expect(decisions.get('loser-self')).toMatchObject({
      active: false,
      changed: true
    });
  });
  it('reactivates an inactive survivor signature instead of rewriting the active loser row into a unique-key collision', () => {
    const rows = [
      {
        id: 'survivor-inactive',
        sourcePartyId: 'survivor',
        targetPartyId: 'target',
        relationType: 'member',
        active: false
      },
      {
        id: 'loser-active',
        sourcePartyId: 'loser',
        targetPartyId: 'target',
        relationType: 'member',
        active: true
      }
    ] as never;
    const states = new Map([
      ['survivor', 'active'],
      ['loser', 'active'],
      ['target', 'active']
    ] as const);
    const decisions = new Map(
      decideCrmMergeRelationships(rows, 'survivor', 'loser', states).map(
        (row) => [row.id, row]
      )
    );
    expect(decisions.get('survivor-inactive')).toMatchObject({
      active: true,
      changed: true
    });
    expect(decisions.get('loser-active')).toMatchObject({
      active: false,
      changed: true
    });
  });
  it('locks both merge principals even if no relationship currently mentions the survivor', () => {
    expect(
      crmMergeRelationshipParticipantIds(
        [{ sourcePartyId: 'loser', targetPartyId: 'target' }] as never,
        'survivor',
        'loser'
      )
    ).toEqual(['loser', 'survivor', 'target']);
  });
  it('issues an actor-bound receipt using only a token hash and a stable plan hash', async () => {
    const repo = repository();
    const service = createCrmMergeService({
      repository: repo,
      clock: { now: () => new Date('2026-08-22T12:00:00.000Z') },
      idFactory: { next: () => 'review-id' },
      tokenProvider: { next: () => 'raw-review-token' },
      hashProvider: {
        hash: (value) =>
          value === 'raw-review-token' ? 'a'.repeat(64) : 'b'.repeat(64)
      },
      reviewTtlMs: 1_000
    });
    const result = await service.preview(
      {
        survivorPartyId: 'party-survivor',
        loserPartyId: 'party-loser',
        requestId: 'prepare-1'
      },
      actor
    );
    expect(result).toMatchObject({ ok: true, status: 200 });
    if (!result.ok) return;
    expect(result.data.reviewToken).toBe('raw-review-token');
    expect(result.data.expiresAt).toBe('2026-08-22T12:00:01.000Z');
    expect(repo.issueReview).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: actor.userId,
        ipAddress: actor.ipAddress,
        auditCorrelationId: expect.any(String),
        requestId: 'prepare-1',
        tokenHash: 'a'.repeat(64),
        planHash: 'b'.repeat(64)
      })
    );
    expect(
      JSON.stringify((repo.issueReview as ReturnType<typeof vi.fn>).mock.calls)
    ).not.toContain('raw-review-token');
  });

  it('returns a safe restart-review conflict for an idempotent prepare replay, without exposing another raw token', async () => {
    const repo = repository();
    (repo.issueReview as ReturnType<typeof vi.fn>).mockResolvedValue({
      outcome: 'duplicate'
    });
    const service = createCrmMergeService({
      repository: repo,
      hashProvider: { hash: () => 'a'.repeat(64) }
    });
    await expect(
      service.preview(
        {
          survivorPartyId: 'party-survivor',
          loserPartyId: 'party-loser',
          requestId: 'prepare-replay'
        },
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 409 });
    expect(repo.issueReview).toHaveBeenCalledTimes(1);
  });

  it('does not treat another staff actor as an idempotent merge replay', () => {
    const row = {
      survivorPartyId: 'party-survivor',
      loserPartyId: 'party-loser',
      planHash: 'a'.repeat(64),
      actorId: 'staff-1'
    };
    expect(isCrmMergeRequestReplay(row, { ...row, actorId: 'staff-1' })).toBe(
      true
    );
    expect(isCrmMergeRequestReplay(row, { ...row, actorId: 'staff-2' })).toBe(
      false
    );
  });

  it('maps expiration, actor, version and plan conflicts to a retryable human review', async () => {
    const repo = repository();
    (repo.apply as ReturnType<typeof vi.fn>).mockResolvedValue({
      outcome: 'conflict'
    });
    const service = createCrmMergeService({
      repository: repo,
      hashProvider: { hash: () => 'a'.repeat(64) },
      auditCorrelationIdFactory: { next: () => 'audit-correlation' }
    });
    const result = await service.apply(
      {
        survivorPartyId: 'party-survivor',
        loserPartyId: 'party-loser',
        survivorExpectedVersion: 2,
        loserExpectedVersion: 3,
        planHash: 'b'.repeat(64),
        reviewToken: 'only-once',
        requestId: 'request-1'
      },
      actor
    );
    expect(result).toEqual({
      ok: false,
      status: 409,
      message: expect.any(String)
    });
    expect(repo.apply).toHaveBeenCalledWith(
      expect.objectContaining({
        reviewTokenHash: 'a'.repeat(64),
        survivorExpectedVersion: 2,
        loserExpectedVersion: 3
      })
    );
  });

  it('preserves a same-request replay as unchanged without asking for a new receipt', async () => {
    const repo = repository();
    (repo.apply as ReturnType<typeof vi.fn>).mockResolvedValue({
      outcome: 'unchanged',
      survivorPartyId: 'party-survivor',
      version: 3
    });
    const service = createCrmMergeService({
      repository: repo,
      hashProvider: { hash: () => 'a'.repeat(64) },
      auditCorrelationIdFactory: { next: () => 'audit-correlation' }
    });
    await expect(
      service.apply(
        {
          survivorPartyId: 'party-survivor',
          loserPartyId: 'party-loser',
          survivorExpectedVersion: 2,
          loserExpectedVersion: 3,
          planHash: 'b'.repeat(64),
          reviewToken: 'only-once',
          requestId: 'request-1'
        },
        actor
      )
    ).resolves.toEqual({
      ok: true,
      status: 200,
      data: {
        outcome: 'unchanged',
        survivorPartyId: 'party-survivor',
        version: 3
      }
    });
  });

  it('does not issue a review for a duplicate party, inactive party, or capacity-refused plan', async () => {
    const repo = repository();
    (repo.previewPlan as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ outcome: 'limit-exceeded' });
    const service = createCrmMergeService({ repository: repo });
    await expect(
      service.preview(
        {
          survivorPartyId: 'same',
          loserPartyId: 'same',
          requestId: 'prepare-same'
        },
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 400 });
    await expect(
      service.preview(
        {
          survivorPartyId: 'party-survivor',
          loserPartyId: 'party-loser',
          requestId: 'prepare-missing'
        },
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 404 });
    await expect(
      service.preview(
        {
          survivorPartyId: 'party-survivor',
          loserPartyId: 'party-loser',
          requestId: 'prepare-limit'
        },
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 413 });
    expect(repo.issueReview).not.toHaveBeenCalled();
  });

  it('returns validation rather than an infrastructure error for malformed review evidence', async () => {
    const service = createCrmMergeService({ repository: repository() });
    await expect(
      service.apply(
        {
          survivorPartyId: 'party-survivor',
          loserPartyId: 'party-loser',
          survivorExpectedVersion: 2,
          loserExpectedVersion: 3,
          planHash: 'not-a-hash',
          reviewToken: 'review',
          requestId: 'request-1'
        },
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 400 });
  });

  it('rejects non-canonical hash-provider output and uppercase client plan hashes', async () => {
    const invalidProvider = createCrmMergeService({
      repository: repository(),
      hashProvider: { hash: () => 'A'.repeat(64) }
    });
    await expect(
      invalidProvider.preview(
        {
          survivorPartyId: 'party-survivor',
          loserPartyId: 'party-loser',
          requestId: 'prepare-invalid'
        },
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 503 });
    const service = createCrmMergeService({
      repository: repository(),
      hashProvider: { hash: () => 'a'.repeat(64) }
    });
    await expect(
      service.apply(
        {
          survivorPartyId: 'party-survivor',
          loserPartyId: 'party-loser',
          survivorExpectedVersion: 2,
          loserExpectedVersion: 3,
          planHash: 'A'.repeat(64),
          reviewToken: 'review',
          requestId: 'request-1'
        },
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 400 });
  });
});
