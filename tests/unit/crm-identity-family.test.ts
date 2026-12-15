import { describe, expect, it } from 'vitest';
import { privateDomainBounds } from '@carlinacms/core/private-domain-capabilities';
import {
  createCrmIdentityFamilyRepository,
  resolveCrmIdentityFamilyGraph,
  type CrmIdentityGraphInput,
  type CrmIdentityPartyProjection,
  type CrmIdentityRedirectProjection
} from '@carlinacms/module-crm/server/identity-repository';
import { computeCrmIdentityFamilyCommitment } from '@carlinacms/module-crm/server/identity-contracts';
import { createCrmDataSubjectIdentityProvider } from '@carlinacms/module-crm/server/provider';
import type { CrmDatabase } from '@carlinacms/module-crm/server/database';

function graph(
  parties: readonly CrmIdentityPartyProjection[],
  redirects: readonly CrmIdentityRedirectProjection[],
  overrides: Partial<
    Pick<CrmIdentityGraphInput, 'maxFamilyMembers' | 'maxRedirectDepth'>
  > = {}
) {
  return resolveCrmIdentityFamilyGraph({
    requestedSubjectId: 'requested',
    correlationId: 'corr-identity',
    parties,
    redirects,
    maxFamilyMembers: privateDomainBounds.identityFamilyMembers,
    maxRedirectDepth: privateDomainBounds.identityRedirectDepth,
    ...overrides
  });
}

function party(
  id: string,
  state: CrmIdentityPartyProjection['state'] = 'active',
  lockVersion = 1
): CrmIdentityPartyProjection {
  return { id, state, lockVersion };
}

function redirect(
  loserPartyId: string,
  survivorPartyId: string
): CrmIdentityRedirectProjection {
  return { loserPartyId, survivorPartyId };
}

describe('CRM identity-family graph contract', () => {
  it.each(['active', 'restricted', 'anonymized'] as const)(
    'resolves a direct %s party without PII-bearing projections',
    (state) => {
      const result = graph([party('requested', state, 4)], []);
      expect(result).toEqual({
        ok: true,
        value: {
          requestedSubjectId: 'requested',
          canonicalSubjectId: 'requested',
          memberSubjectIds: ['requested'],
          canonicalState: state,
          canonicalVersion: 4,
          familyCommitment: computeCrmIdentityFamilyCommitment({
            canonicalSubjectId: 'requested',
            canonicalState: state,
            canonicalVersion: 4,
            memberSubjectIds: ['requested']
          }),
          correlationId: 'corr-identity'
        }
      });
    }
  );

  it('resolves a requested merged predecessor and all reverse branches deterministically', () => {
    const result = resolveCrmIdentityFamilyGraph({
      requestedSubjectId: 'a',
      correlationId: 'corr-family',
      parties: [
        party('z', 'active', 9),
        party('b', 'merged'),
        party('a', 'merged'),
        party('c', 'merged'),
        party('d', 'merged')
      ],
      redirects: [
        redirect('a', 'b'),
        redirect('b', 'z'),
        redirect('c', 'b'),
        redirect('d', 'c')
      ],
      maxFamilyMembers: privateDomainBounds.identityFamilyMembers,
      maxRedirectDepth: privateDomainBounds.identityRedirectDepth
    });
    expect(result).toEqual({
      ok: true,
      value: {
        requestedSubjectId: 'a',
        canonicalSubjectId: 'z',
        memberSubjectIds: ['a', 'b', 'c', 'd', 'z'],
        canonicalState: 'active',
        canonicalVersion: 9,
        familyCommitment: computeCrmIdentityFamilyCommitment({
          canonicalSubjectId: 'z',
          canonicalState: 'active',
          canonicalVersion: 9,
          memberSubjectIds: ['a', 'b', 'c', 'd', 'z']
        }),
        correlationId: 'corr-family'
      }
    });
  });

  it('orders a direct canonical family and preserves both requested and canonical ids', () => {
    const result = graph(
      [
        party('requested', 'merged'),
        party('canonical', 'restricted'),
        party('branch', 'merged')
      ],
      [redirect('requested', 'canonical'), redirect('branch', 'canonical')]
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.memberSubjectIds).toEqual([
        'branch',
        'canonical',
        'requested'
      ]);
      expect(result.value.memberSubjectIds).toContain(
        result.value.requestedSubjectId
      );
      expect(result.value.memberSubjectIds).toContain(
        result.value.canonicalSubjectId
      );
    }
  });

  it.each(['active', 'restricted', 'anonymized'] as const)(
    'rejects a terminal %s party that still has an outgoing redirect',
    (state) => {
      expect(
        graph(
          [party('requested', state), party('target', 'active')],
          [redirect('requested', 'target')]
        )
      ).toEqual({ ok: false, code: 'topology-conflict' });
    }
  );

  it('produces a deterministic commitment that changes with canonical state, version, or members', () => {
    const base = {
      canonicalSubjectId: 'canonical',
      canonicalState: 'active' as const,
      canonicalVersion: 3,
      memberSubjectIds: ['canonical', 'merged']
    };
    const first = computeCrmIdentityFamilyCommitment(base);
    expect(first).toMatch(/^[0-9a-f]{64}$/u);
    expect(
      computeCrmIdentityFamilyCommitment({
        ...base,
        memberSubjectIds: ['merged', 'canonical']
      })
    ).toBe(first);
    expect(
      computeCrmIdentityFamilyCommitment({
        ...base,
        canonicalState: 'restricted'
      })
    ).not.toBe(first);
    expect(
      computeCrmIdentityFamilyCommitment({ ...base, canonicalVersion: 4 })
    ).not.toBe(first);
    expect(
      computeCrmIdentityFamilyCommitment({
        ...base,
        memberSubjectIds: ['canonical', 'merged', 'third']
      })
    ).not.toBe(first);
  });

  it.each([
    ['not-found', [party('other')], []],
    ['missing-redirect', [party('requested', 'merged')], []],
    [
      'missing-redirect',
      [party('requested', 'merged'), party('canonical', 'active')],
      [redirect('requested', 'missing')]
    ],
    [
      'missing-redirect',
      [party('requested', 'merged'), party('canonical', 'merged')],
      [redirect('requested', 'canonical')]
    ],
    [
      'cycle-detected',
      [party('requested', 'merged'), party('canonical', 'merged')],
      [redirect('requested', 'canonical'), redirect('canonical', 'requested')]
    ],
    [
      'topology-conflict',
      [party('requested', 'active'), party('branch', 'active')],
      [redirect('branch', 'requested')]
    ]
  ] as const)('fails closed with %s', (code, parties, redirects) => {
    const result = graph(parties, redirects);
    expect(result).toEqual({ ok: false, code });
  });

  it('enforces family-member and redirect-depth bounds instead of returning partial families', () => {
    expect(
      graph(
        [
          party('requested', 'merged'),
          party('canonical'),
          party('branch', 'merged')
        ],
        [redirect('requested', 'canonical'), redirect('branch', 'canonical')],
        { maxFamilyMembers: 2 }
      )
    ).toEqual({ ok: false, code: 'limit-exceeded' });

    expect(
      graph(
        [
          party('requested', 'merged'),
          party('middle', 'merged'),
          party('canonical')
        ],
        [redirect('requested', 'middle'), redirect('middle', 'canonical')],
        { maxRedirectDepth: 1 }
      )
    ).toEqual({ ok: false, code: 'limit-exceeded' });
  });

  it('rejects invalid requests without echoing unsafe caller data and maps database failures to unavailable', async () => {
    const database = {
      transaction: async () => {
        throw new Error('database unavailable');
      }
    } as unknown as CrmDatabase;
    const repository = createCrmIdentityFamilyRepository({ database });
    const invalid = await repository.resolveIdentityFamily({
      subjectId: 'bad\u0000subject',
      correlationId: 'bad correlation\u0000'
    });
    expect(invalid).toEqual({
      ok: false,
      error: { code: 'invalid-input', retryable: false, correlationId: '' }
    });

    const unavailable = await repository.resolveIdentityFamily({
      subjectId: 'party-1',
      correlationId: 'corr-db'
    });
    expect(unavailable).toEqual({
      ok: false,
      error: { code: 'unavailable', retryable: true, correlationId: 'corr-db' }
    });
  });

  it.each([
    ['deadlock', { code: 'ER_LOCK_DEADLOCK', errno: 1213 }],
    ['lock timeout', { code: 'ER_LOCK_WAIT_TIMEOUT', errno: 1205 }]
  ] as const)(
    'retries a transient %s through the public repository contract',
    async (_label, failure) => {
      let attempts = 0;
      const database = {
        transaction: async () => {
          attempts += 1;
          throw failure;
        }
      } as unknown as CrmDatabase;
      const result = await createCrmIdentityFamilyRepository({
        database
      }).resolveIdentityFamily({
        subjectId: 'party-transient',
        correlationId: 'corr-transient'
      });
      expect(attempts).toBe(3);
      expect(result).toEqual({
        ok: false,
        error: {
          code: 'unavailable',
          retryable: true,
          correlationId: 'corr-transient'
        }
      });
    }
  );

  it('classifies MariaDB ER_CHECKREAD as a retryable topology conflict without replaying the transaction', async () => {
    let attempts = 0;
    const database = {
      transaction: async () => {
        attempts += 1;
        throw { code: 'ER_CHECKREAD', errno: 1020 };
      }
    } as unknown as CrmDatabase;
    const result = await createCrmIdentityFamilyRepository({
      database
    }).resolveIdentityFamily({
      subjectId: 'party-checkread',
      correlationId: 'corr-checkread'
    });
    expect(attempts).toBe(1);
    expect(result).toEqual({
      ok: false,
      error: {
        code: 'topology-conflict',
        retryable: true,
        correlationId: 'corr-checkread'
      }
    });
  });

  it('composes only the private identity capability token', () => {
    const database = {} as CrmDatabase;
    const provider = createCrmDataSubjectIdentityProvider({ database });
    expect(provider.capability.id).toBe('privacy.data-subject-identity');
    expect(provider.capability.version).toBe(1);
    expect(typeof provider.value.resolveIdentityFamily).toBe('function');
  });
});
