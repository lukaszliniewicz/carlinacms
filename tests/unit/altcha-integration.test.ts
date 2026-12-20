import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { solveChallenge, type Challenge } from 'altcha-lib';
import { deriveKey } from 'altcha-lib/algorithms/pbkdf2';
import { altchaCmsModule } from '../../packages/integration-altcha/src/definition';
import {
  altchaChallengeResponse,
  createAltchaIntegration
} from '../../packages/integration-altcha/src/server';
import type {
  AltchaChallengeConsumeInput,
  AltchaChallengeRecordInput,
  AltchaChallengeRepository
} from '../../packages/integration-altcha/src/repository';

const protocolId = 'booking.public-reservation.submit';
const partition = 'booking-browser-session';

function memoryRepository(options: { readonly throwOnConsume?: boolean } = {}) {
  const records: AltchaChallengeRecordInput[] = [];
  const consumed = new Set<string>();
  const repository: AltchaChallengeRepository = {
    async issue(input) {
      records.push(input);
    },
    async consume(input: AltchaChallengeConsumeInput) {
      if (options.throwOnConsume) throw new Error('private database detail');
      const record = records.find(
        (candidate) =>
          candidate.protocolId === input.protocolId &&
          candidate.challengeKeyHash === input.challengeKeyHash
      );
      if (!record) return 'missing';
      if (consumed.has(record.challengeKeyHash)) return 'replayed';
      if (record.expiresAt.getTime() < input.at.getTime()) return 'expired';
      consumed.add(record.challengeKeyHash);
      return 'consumed';
    },
    async purgeExpired() {
      return 0;
    }
  };
  return { records, repository };
}

function integration(repository: AltchaChallengeRepository) {
  return createAltchaIntegration({
    masterSecret: 'correct horse battery staple has enough bytes',
    repository,
    protocols: {
      [protocolId]: {
        cost: 1_000,
        counterMinimum: 1_000,
        counterMaximum: 1_000,
        ttlSeconds: 5 * 60
      }
    }
  });
}

async function solvedToken(challenge: Challenge): Promise<string> {
  const solution = await solveChallenge({
    challenge,
    deriveKey,
    timeout: 30_000
  });
  if (!solution) throw new Error('Test challenge was not solved.');
  return Buffer.from(JSON.stringify({ challenge, solution }), 'utf8').toString(
    'base64'
  );
}

function proofInput(
  token: string,
  overrides: Partial<{ protocolId: string; partition: string }> = {}
) {
  return {
    request: new Request('https://booking.example.test/pl/booking', {
      method: 'POST'
    }),
    protocolId: overrides.protocolId ?? protocolId,
    partition: overrides.partition ?? partition,
    correlationId: '246676e3-fdcf-4437-af18-c182cf190a1a',
    token
  };
}

describe('self-hosted ALTCHA integration', () => {
  it('owns a migration-backed optional integration and locally bundled widget', async () => {
    expect(altchaCmsModule).toMatchObject({ id: 'altcha', operations: [] });
    const manifest = JSON.parse(
      await readFile('packages/integration-altcha/package.json', 'utf8')
    );
    expect(manifest.carlinacms).toMatchObject({
      role: 'integration',
      releaseTrain: 'platform',
      schemaVersion: 1
    });
    expect(manifest.dependencies).toMatchObject({
      altcha: '3.9.0',
      'altcha-lib': '2.10.0'
    });
    expect(manifest.exports['./components/*']).toBe('./src/components/*');
  });

  it('ships one immutable guarded migration with byte-identical adoption proof', async () => {
    const root = 'packages/integration-altcha';
    const manifest = JSON.parse(
      await readFile(`${root}/migrations/manifest.json`, 'utf8')
    );
    expect(manifest).toMatchObject({
      owner: '@carlinacms/integration-altcha',
      schemaVersion: 1,
      migrations: [{ id: '@carlinacms/integration-altcha:0001' }]
    });
    const entry = manifest.migrations[0];
    for (const artifact of [
      { file: entry.file, checksum: entry.checksum },
      entry.safety.preflight,
      entry.safety.postflight,
      entry.safety.rollback,
      entry.safety.postRollback,
      entry.adoption.postflight
    ]) {
      const source = await readFile(`${root}/${artifact.file}`);
      expect(createHash('sha256').update(source).digest('hex')).toBe(
        artifact.checksum
      );
    }
    const postflight = await readFile(
      `${root}/${entry.safety.postflight.file}`,
      'utf8'
    );
    const adoption = await readFile(
      `${root}/${entry.adoption.postflight.file}`,
      'utf8'
    );
    const rollback = await readFile(
      `${root}/${entry.safety.rollback.file}`,
      'utf8'
    );
    expect(adoption).toBe(postflight);
    expect(postflight).toContain('altcha_0001_postflight_guard_ck');
    expect(postflight).toContain("@@version LIKE '11.8.%'");
    expect(postflight).toContain("@@version LIKE '8.4.%'");
    expect(rollback).toContain("'DO 0'");
    expect(rollback).toContain('altcha_0001_rollback_guard_ck');
  });

  it('issues a signed partition-bound challenge without persisting the raw partition', async () => {
    const { records, repository } = memoryRepository();
    const challenge = await integration(repository).issueChallenge({
      protocolId,
      partition
    });
    expect(challenge.signature).toMatch(/^[0-9a-f]{64}$/u);
    expect(challenge.parameters).toMatchObject({
      algorithm: 'PBKDF2/SHA-256',
      cost: 1_000,
      keyLength: 32,
      data: {
        protocolId,
        challengeId: expect.stringMatching(/^[0-9a-f-]{36}$/u),
        partitionHash: expect.stringMatching(/^[0-9a-f]{64}$/u)
      }
    });
    expect(JSON.stringify(records)).not.toContain(partition);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      protocolId,
      challengeKeyHash: expect.stringMatching(/^[0-9a-f]{64}$/u)
    });
  });

  it('accepts a valid solution exactly once and rejects replay or changed binding', async () => {
    const first = memoryRepository();
    const adapter = integration(first.repository);
    const token = await solvedToken(
      await adapter.issueChallenge({ protocolId, partition })
    );
    await expect(adapter.abuseProof.verify(proofInput(token))).resolves.toEqual(
      { outcome: 'accepted' }
    );
    await expect(adapter.abuseProof.verify(proofInput(token))).resolves.toEqual(
      { outcome: 'rejected' }
    );

    const second = memoryRepository();
    const secondAdapter = integration(second.repository);
    const secondToken = await solvedToken(
      await secondAdapter.issueChallenge({ protocolId, partition })
    );
    await expect(
      secondAdapter.abuseProof.verify(
        proofInput(secondToken, { partition: 'different-session' })
      )
    ).resolves.toEqual({ outcome: 'rejected' });
  });

  it('accepts only one of two concurrent submissions for the same solved challenge', async () => {
    const store = memoryRepository();
    const adapter = integration(store.repository);
    const token = await solvedToken(
      await adapter.issueChallenge({ protocolId, partition })
    );
    const outcomes = await Promise.all([
      adapter.abuseProof.verify(proofInput(token)),
      adapter.abuseProof.verify(proofInput(token))
    ]);
    expect(outcomes).toEqual(
      expect.arrayContaining([{ outcome: 'accepted' }, { outcome: 'rejected' }])
    );
  });

  it('rejects malformed and cryptographically modified payloads before durable consumption', async () => {
    const store = memoryRepository();
    const adapter = integration(store.repository);
    const challenge = await adapter.issueChallenge({ protocolId, partition });
    const token = await solvedToken(challenge);
    const decoded = JSON.parse(Buffer.from(token, 'base64').toString('utf8'));
    decoded.challenge.parameters.data.protocolId = 'contact.submit';
    const tampered = Buffer.from(JSON.stringify(decoded), 'utf8').toString(
      'base64'
    );
    for (const candidate of ['', 'not base64!', tampered]) {
      await expect(
        adapter.abuseProof.verify(proofInput(candidate))
      ).resolves.toEqual({ outcome: 'rejected' });
    }
    expect(store.records).toHaveLength(1);
  });

  it('lets repository outages propagate to the universal transient-retry guard', async () => {
    const store = memoryRepository({ throwOnConsume: true });
    const adapter = integration(store.repository);
    const token = await solvedToken(
      await adapter.issueChallenge({ protocolId, partition })
    );
    await expect(adapter.abuseProof.verify(proofInput(token))).rejects.toThrow(
      'private database detail'
    );
  });

  it('returns a no-store challenge response and rejects unsafe configuration', async () => {
    const store = memoryRepository();
    const challenge = await integration(store.repository).issueChallenge({
      protocolId,
      partition
    });
    const response = altchaChallengeResponse(challenge);
    expect(response.headers.get('cache-control')).toBe('no-store, max-age=0');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    await expect(response.json()).resolves.toMatchObject({
      parameters: { algorithm: 'PBKDF2/SHA-256' }
    });

    expect(() =>
      createAltchaIntegration({
        masterSecret: 'short',
        repository: store.repository,
        protocols: { [protocolId]: {} }
      })
    ).toThrow(/masterSecret/u);
    expect(() =>
      createAltchaIntegration({
        masterSecret: 'correct horse battery staple has enough bytes',
        repository: store.repository,
        protocols: {
          [protocolId]: { counterMinimum: 2_000, counterMaximum: 1_000 }
        }
      })
    ).toThrow(/counterMaximum/u);
  });
});
