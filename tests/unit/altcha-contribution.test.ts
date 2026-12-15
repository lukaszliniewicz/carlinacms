import { describe, expect, it, vi } from 'vitest';
import { solveChallenge, type Challenge } from 'altcha-lib';
import { deriveKey } from 'altcha-lib/algorithms/pbkdf2';

import type { SiteDefinition } from '@carlinacms/core/site-definition';
import {
  composeSite,
  defineContribution,
  entry,
  type SiteContribution
} from '@carlinacms/sveltekit/server/composition';
import {
  publicProtocolAbuseProofCapability,
  publicProtocolAbuseProofProtocolCollection
} from '@carlinacms/sveltekit/server/operations/abuse-proof';
import type {
  AltchaChallengeConsumeInput,
  AltchaChallengeRecordInput
} from '../../packages/integration-altcha/src/repository';
import {
  ALTCHA_DEFAULT_CONTRIBUTION_POLICY,
  altchaContribution
} from '../../packages/integration-altcha/src/contribution';
import type { AltchaProtocolPolicy } from '../../packages/integration-altcha/src/server';

const protocolId = 'booking.public-reservation.offer';
const partition = 'ip:203.0.113.10';
const masterSecret = 'correct horse battery staple has enough bytes';

/** The durable ledger the mocked database-backed factory feeds. */
const altcha = vi.hoisted(() => ({
  options: [] as Record<string, unknown>[],
  records: [] as AltchaChallengeRecordInput[],
  consumed: new Set<string>()
}));

vi.mock(
  '../../packages/integration-altcha/src/server',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../packages/integration-altcha/src/server')
      >();
    return {
      ...actual,
      createDatabaseBackedAltchaIntegration: (
        options: Parameters<
          typeof actual.createDatabaseBackedAltchaIntegration
        >[0]
      ) => {
        altcha.options.push(options as unknown as Record<string, unknown>);
        return actual.createAltchaIntegration({
          masterSecret: options.masterSecret,
          protocols: options.protocols,
          ...(options.now ? { now: options.now } : {}),
          repository: {
            async issue(input: AltchaChallengeRecordInput) {
              altcha.records.push(input);
            },
            async consume(input: AltchaChallengeConsumeInput) {
              const record = altcha.records.find(
                (candidate) =>
                  candidate.protocolId === input.protocolId &&
                  candidate.challengeKeyHash === input.challengeKeyHash
              );
              if (!record) return 'missing';
              if (altcha.consumed.has(record.challengeKeyHash))
                return 'replayed';
              if (record.expiresAt.getTime() < input.at.getTime())
                return 'expired';
              altcha.consumed.add(record.challengeKeyHash);
              return 'consumed';
            },
            async purgeExpired() {
              return 0;
            }
          }
        });
      }
    };
  }
);

const site = {
  id: 'test-site',
  name: 'Test site',
  localization: {
    primaryLocale: 'en',
    fallbackLocale: 'en',
    locales: [
      {
        code: 'en',
        englishName: 'English',
        nativeName: 'English',
        direction: 'ltr',
        ogLocale: 'en_GB',
        status: 'active',
        sortOrder: 1
      }
    ]
  },
  mail: { defaultFrom: 'site@example.test' }
} as unknown as SiteDefinition;

function environment(
  overrides: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  return { ALTCHA_MASTER_SECRET: masterSecret, ...overrides };
}

function configure(overrides: Record<string, string | undefined> = {}): {
  readonly claimKeys: ReturnType<typeof vi.fn>;
  readonly run: () => unknown;
} {
  const claimKeys = vi.fn();
  const contribution = altchaContribution();
  const context = {
    environment: environment(overrides),
    site,
    claimKeys,
    provided: () => true
  };
  return {
    claimKeys,
    run: () => contribution.configure!(context)
  };
}

function protocolsContribution(
  protocolIds: readonly string[] = [protocolId]
): SiteContribution {
  return defineContribution({
    id: 'test.abuse-proof-protocols',
    adds: [publicProtocolAbuseProofProtocolCollection],
    bind: () => ({
      entries: protocolIds.map((registered) =>
        entry(
          publicProtocolAbuseProofProtocolCollection,
          Object.freeze({ protocolId: registered })
        )
      )
    })
  });
}

function compose(
  options: {
    readonly policy?: AltchaProtocolPolicy;
    readonly protocolIds?: readonly string[];
    readonly environment?: Record<string, string | undefined>;
  } = {}
) {
  const contribution = altchaContribution(
    options.policy ? { policy: options.policy } : undefined
  );
  const composition = composeSite({
    site,
    registry: { hasModule: () => true },
    database: () => ({ transaction: vi.fn(), select: vi.fn() }),
    contributions: [
      contribution,
      protocolsContribution(options.protocolIds ?? [protocolId])
    ],
    environment: () => options.environment ?? environment()
  });
  return { contribution, composition };
}

function solvedToken(challenge: Challenge): Promise<string> {
  return solveChallenge({ challenge, deriveKey, timeout: 30_000 }).then(
    (solution) => {
      if (!solution) throw new Error('Test challenge was not solved.');
      return Buffer.from(
        JSON.stringify({ challenge, solution }),
        'utf8'
      ).toString('base64');
    }
  );
}

function proofInput(token: string) {
  return {
    request: new Request('https://booking.example.test/pl/booking', {
      method: 'POST'
    }),
    protocolId,
    partition,
    correlationId: '246676e3-fdcf-4437-af18-c182cf190a1a',
    token
  };
}

describe('ALTCHA contribution configuration', () => {
  it.each([
    ['missing', undefined, /must be configured/u],
    ['empty', '', /must be configured/u],
    ['untrimmed', ` ${masterSecret} `, /must be configured/u],
    ['a control character', `${masterSecret}\u0000`, /must be configured/u],
    ['31 bytes', 'a'.repeat(31), /must be 32 to 512 bytes/u],
    ['513 bytes', 'a'.repeat(513), /must be 32 to 512 bytes/u]
  ])('rejects a %s master secret', (_label, value, message) => {
    const { run, claimKeys } = configure({ ALTCHA_MASTER_SECRET: value });
    expect(run).toThrow(message);
    expect(claimKeys).not.toHaveBeenCalled();
  });

  it('claims the master secret in its own key domain', () => {
    const { run, claimKeys } = configure();
    const configuration = run();
    expect(configuration).toEqual({ masterSecret });
    expect(Object.isFrozen(configuration)).toBe(true);
    expect(claimKeys).toHaveBeenCalledTimes(1);
    expect(claimKeys).toHaveBeenCalledWith('altcha.master-secret', [
      Buffer.from(masterSecret, 'utf8')
    ]);
  });

  it('measures the secret in UTF-8 bytes, not characters', () => {
    // 16 two-byte characters are 32 UTF-8 bytes.
    expect(() =>
      configure({ ALTCHA_MASTER_SECRET: 'Ł'.repeat(16) }).run()
    ).not.toThrow();
    expect(() =>
      configure({ ALTCHA_MASTER_SECRET: 'Ł'.repeat(15) }).run()
    ).toThrow(/must be 32 to 512 bytes/u);
  });

  it('renders a configuration failure without the secret', () => {
    const composition = compose({
      environment: { ALTCHA_MASTER_SECRET: 'short' }
    }).composition;
    const issues = composition.readiness().configuration;
    expect(issues).toHaveLength(1);
    expect(issues[0]?.contribution).toBe('@carlinacms/integration-altcha');
    expect(issues[0]?.message).toBe(
      'ALTCHA configuration is invalid: ALTCHA_MASTER_SECRET must be 32 to 512 bytes.'
    );
    expect(JSON.stringify(issues)).not.toContain('short');
  });
});

describe('ALTCHA contribution binding', () => {
  it('keeps the guest-friendly default policy for every registered protocol', async () => {
    altcha.options.length = 0;
    altcha.records.length = 0;
    expect(ALTCHA_DEFAULT_CONTRIBUTION_POLICY).toEqual({
      cost: 1_000,
      counterMinimum: 1_000,
      counterMaximum: 3_000,
      ttlSeconds: 20 * 60
    });
    expect(Object.isFrozen(ALTCHA_DEFAULT_CONTRIBUTION_POLICY)).toBe(true);

    const { composition, contribution } = compose();
    const services = composition.services(contribution);
    await services.provider.issueChallenge({ protocolId, partition });
    expect(altcha.options[0]?.protocols).toEqual({
      [protocolId]: ALTCHA_DEFAULT_CONTRIBUTION_POLICY
    });
    expect(altcha.options[0]?.masterSecret).toBe(masterSecret);
  });

  it('rejects a duplicate protocol registration naming it', () => {
    const { composition, contribution } = compose({
      protocolIds: [protocolId, protocolId]
    });
    expect(() => composition.services(contribution)).toThrow(
      `ALTCHA has a duplicate abuse-proof protocol: ${protocolId}.`
    );
  });

  it('refuses a composition where nothing registers a protocol', () => {
    const { composition, contribution } = compose({ protocolIds: [] });
    expect(() => composition.services(contribution)).toThrow(
      'ALTCHA is listed, but no contribution registers a protocol that requires an abuse proof.'
    );
  });

  it('issues a no-store challenge Response and verifies its solution once', async () => {
    altcha.consumed.clear();
    const { composition, contribution } = compose();
    const services = composition.services(contribution);
    const response = await services.provider.issueChallenge({
      protocolId,
      partition
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store, max-age=0');
    expect(response.headers.get('content-type')).toBe(
      'application/json; charset=utf-8'
    );
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    const challenge = (await response.json()) as Challenge;
    expect(challenge.parameters).toMatchObject({
      algorithm: 'PBKDF2/SHA-256',
      cost: 1_000,
      data: { protocolId }
    });

    const token = await solvedToken(challenge);
    await expect(
      services.provider.verifyProof(proofInput(token))
    ).resolves.toEqual({ outcome: 'accepted' });
    await expect(
      services.provider.verifyProof(proofInput(token))
    ).resolves.toEqual({ outcome: 'rejected' });
  });

  it('provides the same provider through the capability port', async () => {
    const { composition, contribution } = compose();
    const services = composition.services(contribution);
    const port = composition.container.resolve(
      publicProtocolAbuseProofCapability
    );
    expect(services.provider.verifyProof).toBeTypeOf('function');
    const response = await port.issueChallenge({ protocolId, partition });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      parameters: { data: { protocolId } }
    });
  });
});
