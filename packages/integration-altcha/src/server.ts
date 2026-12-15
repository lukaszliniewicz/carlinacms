import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  createChallenge,
  randomInt,
  verifySolution,
  type Challenge,
  type Payload
} from 'altcha-lib';
import { deriveKey } from 'altcha-lib/algorithms/pbkdf2';
import type {
  PublicProtocolAbuseProofResult,
  PublicProtocolGuardPorts
} from '@carlinacms/sveltekit/server/operations/public-protocol';
import {
  createAltchaChallengeRepository,
  type AltchaChallengeRepository,
  type AltchaDatabase
} from './repository';

const PROTOCOL_PATTERN = /^[A-Za-z][A-Za-z0-9._:-]{0,119}$/u;
const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const HEX_32_PATTERN = /^[0-9a-f]{32}$/u;
const HEX_64_PATTERN = /^[0-9a-f]{64}$/u;
const BASE64_PATTERN =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u;
const MASTER_SECRET_MIN_BYTES = 32;
const MASTER_SECRET_MAX_BYTES = 512;
const PARTITION_MAX_BYTES = 512;
const TOKEN_MAX_BYTES = 32 * 1024;
const MIN_TTL_SECONDS = 5 * 60;
const MAX_TTL_SECONDS = 60 * 60;
const MIN_COST = 1_000;
const MAX_COST = 100_000;
const MIN_COUNTER = 1_000;
const MAX_COUNTER = 50_000;
const KEY_LENGTH = 32;
const KEY_PREFIX_LENGTH = 16;
const ALGORITHM = 'PBKDF2/SHA-256';

export const ALTCHA_DEFAULT_RESPONSE_FIELD = 'altcha';

export interface AltchaProtocolPolicy {
  readonly cost?: number;
  readonly counterMinimum?: number;
  readonly counterMaximum?: number;
  readonly ttlSeconds?: number;
}

export interface CreateAltchaIntegrationOptions {
  /** At least 32 UTF-8 bytes; domain-separated keys are derived internally. */
  readonly masterSecret: string;
  readonly repository: AltchaChallengeRepository;
  readonly protocols: Readonly<Record<string, AltchaProtocolPolicy>>;
  readonly now?: () => Date;
}

export interface AltchaChallengeIssueInput {
  readonly protocolId: string;
  /** Stable server-selected public-protocol partition; never persisted raw. */
  readonly partition: string;
}

export interface AltchaIntegration {
  readonly issueChallenge: (
    input: AltchaChallengeIssueInput
  ) => Promise<Challenge>;
  readonly abuseProof: NonNullable<PublicProtocolGuardPorts['abuseProof']>;
}

interface NormalizedPolicy {
  readonly cost: number;
  readonly counterMinimum: number;
  readonly counterMaximum: number;
  readonly ttlSeconds: number;
}

interface AltchaBindingData {
  readonly challengeId: string;
  readonly partitionHash: string;
  readonly protocolId: string;
}

function boundedText(value: unknown, maximumBytes: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.trim() === value &&
    new TextEncoder().encode(value).byteLength <= maximumBytes &&
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    !/[\u0000-\u001f\u007f]/u.test(value)
  );
}

function integer(
  value: unknown,
  minimum: number,
  maximum: number,
  field: string
): number {
  if (
    !Number.isSafeInteger(value) ||
    Number(value) < minimum ||
    Number(value) > maximum
  ) {
    throw new TypeError(
      `${field} must be an integer between ${minimum} and ${maximum}.`
    );
  }
  return Number(value);
}

function policy(
  input: AltchaProtocolPolicy,
  protocolId: string
): NormalizedPolicy {
  const cost = integer(
    input.cost ?? 5_000,
    MIN_COST,
    MAX_COST,
    `${protocolId}.cost`
  );
  const counterMinimum = integer(
    input.counterMinimum ?? 5_000,
    MIN_COUNTER,
    MAX_COUNTER,
    `${protocolId}.counterMinimum`
  );
  const counterMaximum = integer(
    input.counterMaximum ?? 10_000,
    MIN_COUNTER,
    MAX_COUNTER,
    `${protocolId}.counterMaximum`
  );
  if (counterMaximum < counterMinimum)
    throw new TypeError(
      `${protocolId}.counterMaximum must not precede counterMinimum.`
    );
  const ttlSeconds = integer(
    input.ttlSeconds ?? 20 * 60,
    MIN_TTL_SECONDS,
    MAX_TTL_SECONDS,
    `${protocolId}.ttlSeconds`
  );
  return Object.freeze({ cost, counterMinimum, counterMaximum, ttlSeconds });
}

function normalizePolicies(
  value: unknown
): Readonly<Record<string, NormalizedPolicy>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new TypeError('protocols must be a record.');
  const result: Record<string, NormalizedPolicy> = Object.create(
    null
  ) as Record<string, NormalizedPolicy>;
  for (const [protocolId, raw] of Object.entries(value)) {
    if (!PROTOCOL_PATTERN.test(protocolId))
      throw new TypeError('protocols contains an invalid protocol ID.');
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
      throw new TypeError(`${protocolId} policy must be an object.`);
    const keys = Object.keys(raw);
    if (
      keys.some(
        (key) =>
          !['cost', 'counterMinimum', 'counterMaximum', 'ttlSeconds'].includes(
            key
          )
      )
    ) {
      throw new TypeError(`${protocolId} policy contains an unknown field.`);
    }
    result[protocolId] = policy(raw as AltchaProtocolPolicy, protocolId);
  }
  if (Object.keys(result).length === 0)
    throw new TypeError('protocols must not be empty.');
  return Object.freeze(result);
}

function trustedNow(clock: () => Date): Date {
  const value = clock();
  if (!(value instanceof Date) || Number.isNaN(value.getTime()))
    throw new TypeError('now must return a valid Date.');
  return new Date(value.getTime());
}

function derivedSecret(masterSecret: string, purpose: string): string {
  return createHmac('sha256', masterSecret)
    .update(`carlinacms.altcha.${purpose}.v1`)
    .digest('hex');
}

function keyedHash(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('hex');
}

function equalHash(left: string, right: string): boolean {
  if (!HEX_64_PATTERN.test(left) || !HEX_64_PATTERN.test(right)) return false;
  return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}

function decodePayload(token: unknown): Payload | null {
  if (
    !boundedText(token, TOKEN_MAX_BYTES) ||
    token.length % 4 !== 0 ||
    !BASE64_PATTERN.test(token)
  )
    return null;
  try {
    const bytes = Buffer.from(token, 'base64');
    if (bytes.byteLength === 0 || bytes.byteLength > TOKEN_MAX_BYTES)
      return null;
    const value = JSON.parse(bytes.toString('utf8')) as unknown;
    if (typeof value !== 'object' || value === null || Array.isArray(value))
      return null;
    const object = value as Record<string, unknown>;
    if (
      Object.keys(object).length !== 2 ||
      !('challenge' in object) ||
      !('solution' in object)
    )
      return null;
    return value as Payload;
  } catch {
    return null;
  }
}

function bindingData(
  payload: Payload,
  expectedPolicy: NormalizedPolicy
): AltchaBindingData | null {
  const challenge = payload.challenge as Challenge;
  if (!challenge || typeof challenge !== 'object' || Array.isArray(challenge))
    return null;
  if (
    Object.keys(challenge).some(
      (key) => !['parameters', 'signature'].includes(key)
    )
  )
    return null;
  if (!HEX_64_PATTERN.test(challenge.signature ?? '')) return null;
  const parameters = challenge.parameters;
  if (
    !parameters ||
    typeof parameters !== 'object' ||
    Array.isArray(parameters)
  )
    return null;
  if (
    parameters.algorithm !== ALGORITHM ||
    parameters.cost !== expectedPolicy.cost ||
    parameters.keyLength !== KEY_LENGTH ||
    !HEX_32_PATTERN.test(parameters.nonce) ||
    !HEX_32_PATTERN.test(parameters.salt) ||
    !HEX_64_PATTERN.test(parameters.keySignature ?? '') ||
    typeof parameters.expiresAt !== 'number' ||
    !Number.isSafeInteger(parameters.expiresAt) ||
    !HEX_32_PATTERN.test(parameters.keyPrefix)
  )
    return null;
  const data = parameters.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (Object.keys(data).length !== 3) return null;
  const challengeId = data.challengeId;
  const partitionHash = data.partitionHash;
  const protocolId = data.protocolId;
  if (
    typeof challengeId !== 'string' ||
    !UUID_V4_PATTERN.test(challengeId) ||
    typeof partitionHash !== 'string' ||
    !HEX_64_PATTERN.test(partitionHash) ||
    typeof protocolId !== 'string' ||
    !PROTOCOL_PATTERN.test(protocolId)
  )
    return null;
  const solution = payload.solution;
  if (
    !solution ||
    typeof solution !== 'object' ||
    Array.isArray(solution) ||
    Object.keys(solution).some(
      (key) => !['counter', 'derivedKey', 'time'].includes(key)
    ) ||
    !Number.isSafeInteger(solution.counter) ||
    solution.counter < 0 ||
    solution.counter > 0xffffffff ||
    !HEX_64_PATTERN.test(solution.derivedKey) ||
    (solution.time !== undefined &&
      (typeof solution.time !== 'number' ||
        !Number.isFinite(solution.time) ||
        solution.time < 0))
  )
    return null;
  return Object.freeze({ challengeId, partitionHash, protocolId });
}

export function createAltchaIntegration(
  options: CreateAltchaIntegrationOptions
): AltchaIntegration {
  if (!options || typeof options !== 'object')
    throw new TypeError('ALTCHA integration options are required.');
  if (
    !boundedText(options.masterSecret, MASTER_SECRET_MAX_BYTES) ||
    new TextEncoder().encode(options.masterSecret).byteLength <
      MASTER_SECRET_MIN_BYTES
  ) {
    throw new TypeError(
      `masterSecret must contain between ${MASTER_SECRET_MIN_BYTES} and ${MASTER_SECRET_MAX_BYTES} UTF-8 bytes.`
    );
  }
  if (
    !options.repository ||
    typeof options.repository.issue !== 'function' ||
    typeof options.repository.consume !== 'function'
  ) {
    throw new TypeError('A durable ALTCHA challenge repository is required.');
  }
  const protocols = normalizePolicies(options.protocols);
  const clock = options.now ?? (() => new Date());
  const signatureSecret = derivedSecret(
    options.masterSecret,
    'challenge-signature'
  );
  const keySignatureSecret = derivedSecret(
    options.masterSecret,
    'key-signature'
  );
  const partitionSecret = derivedSecret(
    options.masterSecret,
    'partition-binding'
  );
  const challengeKeySecret = derivedSecret(
    options.masterSecret,
    'challenge-key'
  );

  const issueChallenge = async (
    input: AltchaChallengeIssueInput
  ): Promise<Challenge> => {
    const selected = protocols[input.protocolId];
    if (!selected)
      throw new TypeError('The ALTCHA protocol is not configured.');
    if (!boundedText(input.partition, PARTITION_MAX_BYTES))
      throw new TypeError('partition must be bounded and nonblank.');
    const issuedAt = trustedNow(clock);
    const expiresAt = new Date(
      issuedAt.getTime() + selected.ttlSeconds * 1_000
    );
    const challengeId = randomUUID();
    const challenge = await createChallenge({
      algorithm: ALGORITHM,
      cost: selected.cost,
      counter: randomInt(selected.counterMaximum, selected.counterMinimum),
      data: {
        challengeId,
        partitionHash: keyedHash(partitionSecret, input.partition),
        protocolId: input.protocolId
      },
      deriveKey,
      expiresAt,
      hmacSignatureSecret: signatureSecret,
      hmacKeySignatureSecret: keySignatureSecret,
      keyLength: KEY_LENGTH,
      keyPrefixLength: KEY_PREFIX_LENGTH
    });
    await options.repository.issue({
      id: randomUUID(),
      protocolId: input.protocolId,
      challengeKeyHash: keyedHash(challengeKeySecret, challengeId),
      issuedAt,
      expiresAt
    });
    return challenge;
  };

  const abuseProof = Object.freeze({
    async verify(
      input: Parameters<
        NonNullable<PublicProtocolGuardPorts['abuseProof']>['verify']
      >[0]
    ): Promise<PublicProtocolAbuseProofResult> {
      const selected = protocols[input.protocolId];
      if (!selected) throw new Error('The ALTCHA protocol is not configured.');
      const payload = decodePayload(input.token);
      if (!payload) return { outcome: 'rejected' };
      const binding = bindingData(payload, selected);
      if (!binding || binding.protocolId !== input.protocolId)
        return { outcome: 'rejected' };
      if (
        !equalHash(
          binding.partitionHash,
          keyedHash(partitionSecret, input.partition)
        )
      )
        return { outcome: 'rejected' };
      let verification;
      try {
        verification = await verifySolution({
          challenge: payload.challenge,
          deriveKey,
          hmacSignatureSecret: signatureSecret,
          hmacKeySignatureSecret: keySignatureSecret,
          solution: payload.solution
        });
      } catch {
        return { outcome: 'rejected' };
      }
      if (!verification.verified) return { outcome: 'rejected' };
      const consumed = await options.repository.consume({
        protocolId: input.protocolId,
        challengeKeyHash: keyedHash(challengeKeySecret, binding.challengeId),
        at: trustedNow(clock)
      });
      return consumed === 'consumed'
        ? { outcome: 'accepted' }
        : { outcome: 'rejected' };
    }
  });

  return Object.freeze({ issueChallenge, abuseProof });
}

export function createDatabaseBackedAltchaIntegration(
  options: Omit<CreateAltchaIntegrationOptions, 'repository'> & {
    readonly database: AltchaDatabase;
  }
): AltchaIntegration {
  return createAltchaIntegration({
    ...options,
    repository: createAltchaChallengeRepository(options.database)
  });
}

export function altchaChallengeResponse(challenge: Challenge): Response {
  return new Response(JSON.stringify(challenge), {
    status: 200,
    headers: {
      'cache-control': 'no-store, max-age=0',
      'content-type': 'application/json; charset=utf-8',
      'x-content-type-options': 'nosniff'
    }
  });
}

export type { AltchaChallengeRepository, AltchaDatabase } from './repository';
export { createAltchaChallengeRepository } from './repository';
