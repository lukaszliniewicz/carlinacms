import { randomUUID } from 'node:crypto';
import type { CrmPartyUpsertResult } from './contracts';
import {
  CRM_MANUAL_SOURCE,
  type CrmAdminActor,
  type CrmAdminCandidate,
  type CrmAdminCandidateRequest,
  type CrmAdminInteraction,
  type CrmAdminInteractionInput,
  type CrmAdminInteractionListPage,
  type CrmAdminInteractionListRequest,
  type CrmAdminListPage,
  type CrmAdminListRequest,
  type CrmAdminPartyInput,
  type CrmAdminPartyDetail,
  type CrmAdminAssociationReadRequest,
  type CrmAdminTagReplaceInput,
  type CrmAdminRelationshipReplaceInput,
  type CrmAdminResult,
  type CrmAdminServiceOptions
} from './admin-contracts';
import {
  isCrmAssociationKey,
  resolveCrmAssociationCatalog,
  type CrmAssociationCatalog,
  type CrmAssociationRelationshipInput,
  type CrmAdminAssociationProjection
} from './association-contracts';
import { createCrmAdminRepository } from './admin-repository';
import { createCrmInteractionRepository } from './timeline-repository';
import { createCrmAssociationRepository } from './association-repository';
import { createCrmPartyDirectoryRepository } from './repository';
import { createCrmMergeRepository } from './merge-repository';
import { createCrmMergeService } from './merge-service';
import type { CrmMergePreview, CrmMergeService } from './merge-contracts';
import {
  CrmInputError,
  normalizeContact,
  normalizePartySnapshot,
  protectLookup,
  requireCorrelationId,
  requireOpaqueToken,
  validateDistinctContactIdentities
} from './normalizers';

const fallbackClock = { now: () => new Date() };
const fallbackIdFactory = { next: randomUUID };
const fallbackAuditCorrelationIdFactory = { next: randomUUID };
const PARTY_ID_MAX = 36;
const INTERACTION_ID_MAX = 36;
const INTERACTION_TITLE_MAX = 255;
const INTERACTION_BODY_MAX = 12_000;
const INTERACTION_BODY_BYTES_MAX = 60_000;
const INTERACTION_CONTROL_CHARACTERS =
  // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
  /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f-\u009f]/u;
const ASSOCIATION_TAG_MAX = 32;
const ASSOCIATION_RELATIONSHIP_MAX = 64;
const ASSOCIATION_RELATIONSHIP_KEY_MAX = 64;
const EMPTY_ASSOCIATION_CATALOG: CrmAssociationCatalog = Object.freeze({
  defaultLocale: 'en',
  tags: Object.freeze([]),
  relationshipTypes: Object.freeze([])
});

export interface CrmAdminService {
  list(
    request: CrmAdminListRequest,
    actor: CrmAdminActor
  ): Promise<CrmAdminResult<CrmAdminListPage>>;
  read(
    partyId: unknown,
    actor: CrmAdminActor
  ): Promise<CrmAdminResult<CrmAdminPartyDetail>>;
  findCandidates(
    request: CrmAdminCandidateRequest,
    actor: CrmAdminActor
  ): Promise<CrmAdminResult<readonly CrmAdminCandidate[]>>;
  create(
    input: CrmAdminPartyInput,
    createRequestId: unknown,
    actor: CrmAdminActor
  ): Promise<
    CrmAdminResult<{
      partyId: string;
      version: number;
      outcome: 'created' | 'unchanged';
    }>
  >;
  update(
    partyId: unknown,
    input: CrmAdminPartyInput,
    lockVersion: unknown,
    actor: CrmAdminActor
  ): Promise<
    CrmAdminResult<{
      partyId: string;
      version: number;
      outcome: 'updated' | 'unchanged';
    }>
  >;
  listInteractions(
    request: CrmAdminInteractionListRequest,
    actor: CrmAdminActor
  ): Promise<CrmAdminResult<CrmAdminInteractionListPage>>;
  createInteraction(
    partyId: unknown,
    input: CrmAdminInteractionInput,
    requestId: unknown,
    actor: CrmAdminActor
  ): Promise<
    CrmAdminResult<{
      interaction: CrmAdminInteraction;
      outcome: 'created' | 'unchanged';
    }>
  >;
  readAssociations(
    request: CrmAdminAssociationReadRequest,
    actor: CrmAdminActor
  ): Promise<CrmAdminResult<CrmAdminAssociationProjection>>;
  replaceTags(
    input: CrmAdminTagReplaceInput,
    actor: CrmAdminActor
  ): Promise<
    CrmAdminResult<{
      version: number;
      outcome: 'updated' | 'unchanged';
      added: number;
      removed: number;
    }>
  >;
  replaceRelationships(
    input: CrmAdminRelationshipReplaceInput,
    actor: CrmAdminActor
  ): Promise<
    CrmAdminResult<{
      version: number;
      outcome: 'updated' | 'unchanged';
      added: number;
      removed: number;
    }>
  >;
  prepareMerge(
    input: {
      readonly survivorPartyId: unknown;
      readonly loserPartyId: unknown;
      readonly requestId: unknown;
    },
    actor: CrmAdminActor
  ): Promise<CrmAdminResult<CrmMergePreview>>;
  applyMerge(
    input: {
      readonly survivorPartyId: unknown;
      readonly loserPartyId: unknown;
      readonly survivorExpectedVersion: unknown;
      readonly loserExpectedVersion: unknown;
      readonly planHash: unknown;
      readonly reviewToken: unknown;
      readonly requestId: unknown;
    },
    actor: CrmAdminActor
  ): Promise<
    CrmAdminResult<{
      readonly outcome: 'merged' | 'unchanged';
      readonly survivorPartyId: string;
      readonly version: number;
    }>
  >;
}

function ok<T>(data: T, status: 200 | 201 = 200): CrmAdminResult<T> {
  return { ok: true, status, data };
}

function failure<T>(
  status: 400 | 403 | 404 | 409 | 413 | 503,
  message: string,
  code?: string
): CrmAdminResult<T> {
  return { ok: false, status, message, ...(code ? { code } : {}) };
}

function validActor(actor: CrmAdminActor): void {
  if (!actor || (actor.surface !== 'admin' && actor.surface !== 'mcp'))
    throw new Error('CRM administration requires the admin surface or MCP.');
  requireOpaqueToken(actor.userId, 'administrator id', 36);
  requireOpaqueToken(actor.ipAddress, 'administrator IP address', 64);
  if (
    actor.surface === 'admin' &&
    (actor.credentialId !== undefined || actor.operatorAttested !== undefined)
  )
    throw new Error('CRM administration requires a valid attestation.');
  if (actor.credentialId !== undefined)
    requireOpaqueToken(actor.credentialId, 'API credential id', 36);
  if (actor.operatorAttested !== undefined && actor.operatorAttested !== true)
    throw new Error('CRM administration requires a valid attestation.');
}

function validClock(now: Date): Date {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error('Invalid CRM clock output.');
  }
  return now;
}

function positiveVersion(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 1) {
    throw new CrmInputError('lockVersion must be a positive integer.');
  }
  return Number(value);
}

function parseKind(value: unknown): 'person' | 'organization' | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (value === 'person' || value === 'organization') return value;
  throw new CrmInputError('Party kind is invalid.');
}

function parseState(
  value: unknown
): 'active' | 'restricted' | 'anonymized' | 'merged' | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (
    value === 'active' ||
    value === 'restricted' ||
    value === 'anonymized' ||
    value === 'merged'
  )
    return value;
  throw new CrmInputError('Party state is invalid.');
}

function parseListLimit(value: unknown): number {
  if (value === undefined || value === null || value === '') return 25;
  if (value === 25 || value === 50) return value;
  throw new CrmInputError('Choose a supported page size.');
}

function parseCandidateLimit(value: unknown): number {
  if (value === undefined || value === null || value === '') return 10;
  if (Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 10)
    return Number(value);
  throw new CrmInputError('Candidate limit is invalid.');
}

function parseInteractionLimit(value: unknown): number {
  if (value === undefined || value === null || value === '') return 25;
  if (value === 25 || value === 50) return value;
  throw new CrmInputError('Choose a supported interaction page size.');
}

function parseCursor(
  value: unknown
): { updatedAt: Date; id: string } | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw new CrmInputError('Cursor is invalid.');
  try {
    const parsed = JSON.parse(value);
    if (
      !Array.isArray(parsed) ||
      parsed.length !== 2 ||
      typeof parsed[0] !== 'string'
    ) {
      throw new CrmInputError('Cursor is invalid.');
    }
    const updatedAt = new Date(parsed[0]);
    if (!Number.isFinite(updatedAt.getTime()))
      throw new CrmInputError('Cursor is invalid.');
    return {
      updatedAt,
      id: requireOpaqueToken(parsed[1], 'cursor id', PARTY_ID_MAX)
    };
  } catch (cause) {
    if (cause instanceof CrmInputError) throw cause;
    throw new CrmInputError('Cursor is invalid.');
  }
}

function parseInteractionCursor(
  value: unknown
): { occurredAt: Date; id: string } | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string')
    throw new CrmInputError('Interaction cursor is invalid.');
  try {
    const parsed = JSON.parse(value);
    if (
      !Array.isArray(parsed) ||
      parsed.length !== 2 ||
      typeof parsed[0] !== 'string'
    ) {
      throw new CrmInputError('Interaction cursor is invalid.');
    }
    const occurredAt = new Date(parsed[0]);
    if (!Number.isFinite(occurredAt.getTime()))
      throw new CrmInputError('Interaction cursor is invalid.');
    return {
      occurredAt,
      id: requireOpaqueToken(
        parsed[1],
        'interaction cursor id',
        INTERACTION_ID_MAX
      )
    };
  } catch (cause) {
    if (cause instanceof CrmInputError) throw cause;
    throw new CrmInputError('Interaction cursor is invalid.');
  }
}

function parseAssociationPartyId(value: unknown): string {
  return requireOpaqueToken(value, 'partyId', PARTY_ID_MAX);
}

function parseTagKeys(
  value: readonly unknown[] | undefined,
  catalog: CrmAssociationCatalog
): string[] {
  if (!Array.isArray(value) || value.length > ASSOCIATION_TAG_MAX) {
    throw new CrmInputError('Choose no more than 32 CRM tags.');
  }
  const known = new Set(catalog.tags.map((definition) => definition.key));
  const keys = value.map((key) => {
    if (!isCrmAssociationKey(key) || !known.has(key))
      throw new CrmInputError('A CRM tag is not available.');
    return key;
  });
  if (new Set(keys).size !== keys.length)
    throw new CrmInputError('CRM tags must be unique.');
  return keys;
}

function parseRelationships(
  value: CrmAdminRelationshipReplaceInput['relationships'],
  catalog: CrmAssociationCatalog,
  sourcePartyId: string
): CrmAssociationRelationshipInput[] {
  if (!Array.isArray(value) || value.length > ASSOCIATION_RELATIONSHIP_MAX) {
    throw new CrmInputError('Choose no more than 64 CRM relationships.');
  }
  const definitions = new Set(
    catalog.relationshipTypes.map((definition) => definition.key)
  );
  const seen = new Set<string>();
  return value.map((item) => {
    const targetPartyId = requireOpaqueToken(
      item?.targetPartyId,
      'relationship target party id',
      PARTY_ID_MAX
    );
    const relationType = requireOpaqueToken(
      item?.relationType,
      'relationship type',
      ASSOCIATION_RELATIONSHIP_KEY_MAX
    );
    if (!isCrmAssociationKey(relationType) || !definitions.has(relationType)) {
      throw new CrmInputError('A CRM relationship type is not available.');
    }
    if (targetPartyId === sourcePartyId)
      throw new CrmInputError('A CRM party cannot relate to itself.');
    const key = `${targetPartyId}\u0000${relationType}`;
    if (seen.has(key))
      throw new CrmInputError('CRM relationships must be unique.');
    seen.add(key);
    return { targetPartyId, relationType };
  });
}

function resolveAssociationCatalog(
  options: CrmAdminServiceOptions
): CrmAssociationCatalog {
  return resolveCrmAssociationCatalog(
    options.associationCatalog ?? EMPTY_ASSOCIATION_CATALOG
  );
}

function associationLocale(
  options: CrmAdminServiceOptions,
  catalog: CrmAssociationCatalog
): string {
  return options.associationLocale ?? catalog.defaultLocale;
}

function mapAssociationMutation<
  T extends {
    outcome: 'updated' | 'unchanged';
    version: number;
    added: number;
    removed: number;
  }
>(
  result:
    | T
    | null
    | { readonly outcome: 'conflict' }
    | { readonly outcome: 'invalid' }
    | { readonly outcome: 'configuration-drift' }
): CrmAdminResult<T> {
  if (result === null)
    return failure(404, 'CRM party not found or not active.');
  if (result.outcome === 'conflict')
    return failure(
      409,
      'This CRM party changed. Reload it before saving associations.',
      'crm.party_changed'
    );
  if (result.outcome === 'invalid')
    return failure(
      400,
      'The selected CRM association is not compatible with these parties.'
    );
  if (result.outcome === 'configuration-drift') {
    return failure(
      503,
      'Stored CRM associations are not covered by the installation catalogue. Reintroduce or migrate their keys before editing.'
    );
  }
  return ok(result);
}

function normalizeInteractionText(
  value: unknown,
  field: string,
  maximum: number,
  allowNewlines = false
): string {
  if (typeof value !== 'string')
    throw new CrmInputError(`${field} must be text.`);
  const normalized = value.normalize('NFC').replace(/\r\n?/gu, '\n');
  if (INTERACTION_CONTROL_CHARACTERS.test(normalized)) {
    throw new CrmInputError(
      `${field} contains unsupported control characters.`
    );
  }
  if (!allowNewlines && normalized.includes('\n')) {
    throw new CrmInputError(`${field} must be a single line.`);
  }
  const trimmed = normalized.trim();
  if (!trimmed) throw new CrmInputError(`${field} is required.`);
  if (Array.from(trimmed).length > maximum) {
    throw new CrmInputError(`${field} exceeds its maximum length.`);
  }
  return trimmed;
}

function normalizeInteractionInput(input: CrmAdminInteractionInput): {
  title: string;
  body: string;
} {
  const title = normalizeInteractionText(
    input?.title,
    'Note title',
    INTERACTION_TITLE_MAX
  );
  const body = normalizeInteractionText(
    input?.body,
    'Note body',
    INTERACTION_BODY_MAX,
    true
  );
  if (Buffer.byteLength(body, 'utf8') > INTERACTION_BODY_BYTES_MAX) {
    throw new CrmInputError('Note body exceeds its UTF-8 byte limit.');
  }
  return { title, body };
}

function mapDirectoryResult(result: CrmPartyUpsertResult): CrmAdminResult<{
  partyId: string;
  version: number;
  outcome: 'created' | 'updated' | 'unchanged';
}> {
  if (result.ok)
    return ok(
      {
        partyId: result.value.partyId,
        version: result.value.version,
        outcome: result.value.outcome
      },
      result.value.outcome === 'created' ? 201 : 200
    );
  if (result.error.code === 'invalid-input')
    return failure(400, 'The CRM record is not valid.');
  if (result.error.code === 'not-found')
    return failure(404, 'CRM record not found.');
  if (result.error.code === 'conflict' && result.error.reason === 'changed')
    return failure(
      409,
      'This record changed after it was read. Reload it before saving.',
      'crm.record_changed'
    );
  if (result.error.code === 'conflict')
    return failure(
      409,
      'This record is not editable or conflicts with another record.',
      'crm.record_conflict'
    );
  return failure(503, 'CRM is temporarily unavailable.');
}

function mapFailure<T>(cause: unknown): CrmAdminResult<T> {
  if (cause instanceof CrmInputError) return failure(400, cause.message);
  return failure(503, 'CRM is temporarily unavailable.');
}

export function createCrmAdminService(
  options: CrmAdminServiceOptions
): CrmAdminService {
  const adminRepository =
    options.adminRepository ?? createCrmAdminRepository(options.database);
  const interactionRepository =
    options.interactionRepository ??
    createCrmInteractionRepository(options.database);
  const associationRepository =
    options.associationRepository ??
    createCrmAssociationRepository({ database: options.database });
  const directoryRepository =
    options.directoryRepository ??
    createCrmPartyDirectoryRepository({ database: options.database });
  const clock = options.clock ?? fallbackClock;
  const idFactory = options.idFactory ?? fallbackIdFactory;
  const auditCorrelationIdFactory =
    options.auditCorrelationIdFactory ?? fallbackAuditCorrelationIdFactory;
  const mergeService: CrmMergeService =
    options.mergeService ??
    createCrmMergeService({
      repository: createCrmMergeRepository({
        database: options.database,
        lookupProtector: options.lookupProtector,
        defaultPhoneCountry: options.defaultPhoneCountry
      }),
      clock,
      idFactory,
      auditCorrelationIdFactory
    });

  const write = async (
    input: CrmAdminPartyInput,
    sourceKey: string,
    expectedVersion: number | undefined,
    actor: CrmAdminActor
  ) => {
    const auditCorrelationId = requireCorrelationId(
      auditCorrelationIdFactory.next()
    );
    const snapshot = await normalizePartySnapshot(
      {
        kind: input.kind as never,
        names: input.names as never,
        contactPoints: input.contactPoints as never,
        addresses: input.addresses as never,
        source: CRM_MANUAL_SOURCE,
        sourceKey,
        correlationId: auditCorrelationId,
        ...(expectedVersion === undefined ? {} : { expectedVersion })
      },
      options.lookupProtector,
      options.defaultPhoneCountry,
      auditCorrelationId
    );
    return directoryRepository.upsertBySourceKey(snapshot, {
      now: validClock(clock.now()),
      idFactory,
      staffAuditMetadata: {
        actorId: actor.userId,
        ipAddress: actor.ipAddress,
        surface: actor.surface,
        ...(actor.credentialId ? { credentialId: actor.credentialId } : {}),
        ...(actor.operatorAttested ? { operatorAttested: true as const } : {})
      }
    });
  };

  return {
    async list(request, actor) {
      try {
        validActor(actor);
        return ok(
          await adminRepository.list({
            limit: parseListLimit(request?.limit),
            cursor: parseCursor(request?.cursor),
            kind: parseKind(request?.kind),
            state: parseState(request?.state)
          })
        );
      } catch (cause) {
        return mapFailure(cause);
      }
    },

    async read(partyId, actor) {
      try {
        validActor(actor);
        const record = await adminRepository.read(
          requireOpaqueToken(partyId, 'partyId', PARTY_ID_MAX)
        );
        return record ? ok(record) : failure(404, 'CRM record not found.');
      } catch (cause) {
        return mapFailure(cause);
      }
    },

    async findCandidates(request, actor) {
      try {
        validActor(actor);
        const contacts = await Promise.all(
          (request?.contactPoints ?? []).map(async (contact, index) => {
            const normalized = normalizeContact(
              contact as never,
              options.defaultPhoneCountry,
              index
            );
            const lookup = await protectLookup(
              options.lookupProtector,
              normalized.kind === 'email' ? 'contact-email' : 'contact-phone',
              normalized.canonicalValue
            );
            return { ...normalized, lookup };
          })
        );
        validateDistinctContactIdentities(contacts);
        return ok(
          await adminRepository.findCandidates({
            kind: parseKind(request?.kind),
            contacts: contacts.map(({ kind, lookup }) => ({
              kind,
              activeKeys: lookup.activeKeys
            })),
            limit: parseCandidateLimit(request?.limit)
          })
        );
      } catch (cause) {
        return mapFailure(cause);
      }
    },

    async create(input, createRequestId, actor) {
      try {
        validActor(actor);
        const sourceKey = requireOpaqueToken(
          createRequestId,
          'createRequestId',
          128
        );
        const result = mapDirectoryResult(
          await write(input, sourceKey, undefined, actor)
        );
        if (!result.ok) return result;
        return ok(
          {
            partyId: result.data.partyId,
            version: result.data.version,
            outcome:
              result.data.outcome === 'updated'
                ? 'unchanged'
                : result.data.outcome
          },
          result.status
        );
      } catch (cause) {
        return mapFailure(cause);
      }
    },

    async update(partyId, input, lockVersion, actor) {
      try {
        validActor(actor);
        const id = requireOpaqueToken(partyId, 'partyId', PARTY_ID_MAX);
        const sourceKey = await adminRepository.manualSourceKey(id);
        if (!sourceKey)
          return failure(
            409,
            'Only active records created manually in CRM can be edited here.',
            'crm.record_not_editable'
          );
        const result = mapDirectoryResult(
          await write(input, sourceKey, positiveVersion(lockVersion), actor)
        );
        if (!result.ok) return result;
        return ok({
          partyId: result.data.partyId,
          version: result.data.version,
          outcome:
            result.data.outcome === 'created'
              ? 'unchanged'
              : result.data.outcome
        });
      } catch (cause) {
        return mapFailure(cause);
      }
    },

    async listInteractions(request, actor) {
      try {
        validActor(actor);
        const partyId = requireOpaqueToken(
          request?.partyId,
          'partyId',
          PARTY_ID_MAX
        );
        const page = await interactionRepository.listInteractions({
          partyId,
          limit: parseInteractionLimit(request?.limit),
          cursor: parseInteractionCursor(request?.cursor)
        });
        return page
          ? ok(page)
          : failure(404, 'CRM party not found or not active.');
      } catch (cause) {
        return mapFailure(cause);
      }
    },

    async createInteraction(partyId, input, requestId, actor) {
      try {
        validActor(actor);
        const id = requireOpaqueToken(partyId, 'partyId', PARTY_ID_MAX);
        const token = requireOpaqueToken(
          requestId,
          'interaction request id',
          128
        );
        const normalized = normalizeInteractionInput(input);
        const auditCorrelationId = requireCorrelationId(
          auditCorrelationIdFactory.next()
        );
        const result = await interactionRepository.createInteraction({
          partyId: id,
          requestId: token,
          title: normalized.title,
          body: normalized.body,
          occurredAt: validClock(clock.now()),
          actorId: actor.userId,
          ipAddress: actor.ipAddress,
          surface: actor.surface,
          ...(actor.credentialId ? { credentialId: actor.credentialId } : {}),
          ...(actor.operatorAttested
            ? { operatorAttested: true as const }
            : {}),
          auditCorrelationId,
          idFactory
        });
        if (!result) return failure(404, 'CRM party not found or not active.');
        if (result.outcome === 'conflict') {
          return failure(
            409,
            'This note request is no longer current. Reload the party before retrying.',
            'crm.note_request_conflict'
          );
        }
        return ok(
          { interaction: result.interaction, outcome: result.outcome },
          result.outcome === 'created' ? 201 : 200
        );
      } catch (cause) {
        return mapFailure(cause);
      }
    },

    async readAssociations(request, actor) {
      try {
        validActor(actor);
        const partyId = parseAssociationPartyId(request?.partyId);
        const catalog = resolveAssociationCatalog(options);
        const result = await associationRepository.read(
          partyId,
          associationLocale(options, catalog),
          catalog
        );
        return result
          ? ok({ ...result, configured: Boolean(options.associationCatalog) })
          : failure(404, 'CRM party not found or not active.');
      } catch (cause) {
        return mapFailure(cause);
      }
    },

    async replaceTags(input, actor) {
      try {
        validActor(actor);
        if (!options.associationCatalog) {
          return failure(503, 'CRM association catalogue is not configured.');
        }
        const catalog = resolveAssociationCatalog(options);
        const partyId = parseAssociationPartyId(input?.partyId);
        const result = await associationRepository.replaceTags({
          partyId,
          desiredTagKeys: parseTagKeys(input?.tagKeys, catalog),
          expectedVersion: positiveVersion(input?.lockVersion),
          actorId: actor.userId,
          ipAddress: actor.ipAddress,
          surface: actor.surface,
          ...(actor.credentialId ? { credentialId: actor.credentialId } : {}),
          ...(actor.operatorAttested
            ? { operatorAttested: true as const }
            : {}),
          now: validClock(clock.now()),
          idFactory,
          auditCorrelationId: requireCorrelationId(
            auditCorrelationIdFactory.next()
          ),
          tagDefinitions: catalog.tags
        });
        return mapAssociationMutation(result);
      } catch (cause) {
        return mapFailure(cause);
      }
    },

    async replaceRelationships(input, actor) {
      try {
        validActor(actor);
        if (!options.associationCatalog) {
          return failure(503, 'CRM association catalogue is not configured.');
        }
        const catalog = resolveAssociationCatalog(options);
        const partyId = parseAssociationPartyId(input?.partyId);
        const result = await associationRepository.replaceRelationships({
          partyId,
          desiredRelationships: parseRelationships(
            input?.relationships,
            catalog,
            partyId
          ),
          expectedVersion: positiveVersion(input?.lockVersion),
          actorId: actor.userId,
          ipAddress: actor.ipAddress,
          surface: actor.surface,
          ...(actor.credentialId ? { credentialId: actor.credentialId } : {}),
          ...(actor.operatorAttested
            ? { operatorAttested: true as const }
            : {}),
          now: validClock(clock.now()),
          idFactory,
          auditCorrelationId: requireCorrelationId(
            auditCorrelationIdFactory.next()
          ),
          relationshipTypes: catalog.relationshipTypes
        });
        return mapAssociationMutation(result);
      } catch (cause) {
        return mapFailure(cause);
      }
    },

    async prepareMerge(input, actor) {
      try {
        validActor(actor);
        return await mergeService.preview(input, actor);
      } catch (cause) {
        return mapFailure(cause);
      }
    },

    async applyMerge(input, actor) {
      try {
        validActor(actor);
        return await mergeService.apply(input, actor);
      } catch (cause) {
        return mapFailure(cause);
      }
    }
  };
}
