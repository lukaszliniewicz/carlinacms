import { z } from 'zod';
import { boundedArray } from '@carlinacms/sveltekit/server/api/bounded-array';
import { idempotencyKeySchema } from '@carlinacms/sveltekit/server/api/contracts';
import { CRM_ASSOCIATION_KEY_PATTERN } from './association-contracts';

const PARTY_ID_MAX = 36;
const REVIEW_TOKEN_MAX = 256;
const NAME_MAX = 120;
const ORGANIZATION_MAX = 180;
const DISPLAY_NAME_MAX = 240;
const CONTACT_VALUE_MAX = 500;
const STREET_MAX = 255;
const LOCALITY_MAX = 120;
const REGION_MAX = 120;
const POSTAL_CODE_MAX = 32;
const ADDRESS_LABEL_MAX = 120;
const TAG_MAX = 32;
const RELATIONSHIP_MAX = 64;
const INTERACTION_TITLE_MAX = 255;
const INTERACTION_BODY_MAX = 12_000;
const INTERACTION_BODY_BYTES_MAX = 60_000;

function containsControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/** Mirrors the service's opaque-token grammar for party and cursor ids. */
function opaqueString(maximum: number) {
  return z
    .string()
    .min(1)
    .max(maximum)
    .refine(
      (value) => value.trim() === value && !containsControlCharacters(value)
    );
}

const partyId = opaqueString(PARTY_ID_MAX);
const lockVersion = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const listLimit = z.union([z.literal(25), z.literal(50)]);
const partyKind = z.enum(['person', 'organization']);
const partyState = z.enum(['active', 'restricted', 'anonymized', 'merged']);

function validCursorId(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= PARTY_ID_MAX &&
    value.trim() === value &&
    !containsControlCharacters(value)
  );
}

/**
 * The service cursor is a two-element JSON array of an ISO timestamp and an
 * opaque id. The service parses and rejects anything else; this refine keeps
 * the tool schema to the same shape.
 */
function cursorSchema() {
  return z
    .string()
    .min(1)
    .max(256)
    .refine((value) => {
      try {
        const parsed: unknown = JSON.parse(value);
        return (
          Array.isArray(parsed) &&
          parsed.length === 2 &&
          typeof parsed[0] === 'string' &&
          Number.isFinite(new Date(parsed[0]).getTime()) &&
          validCursorId(parsed[1])
        );
      } catch {
        return false;
      }
    });
}

/**
 * The length the service checks: characters after NFC normalisation and
 * trimming, with whitespace collapsed where the service collapses it (names,
 * places and streets, but not contact values). Counting UTF-16 units before
 * normalising would refuse text the service accepts; the service still
 * applies its own exact rules.
 */
function serviceLength(value: string, collapseWhitespace: boolean): number {
  const trimmed = value.normalize('NFC').trim();
  return Array.from(
    collapseWhitespace ? trimmed.replace(/\s+/gu, ' ') : trimmed
  ).length;
}

/**
 * A fixed bound on raw input, deliberately far above every service limit so
 * padding the service would trim still fits, which keeps oversized strings
 * out before they are normalised.
 */
const RAW_TEXT_MAX = 8192;

/** Text within the service's limit, counted as the service counts it. */
function boundedText(maximum: number, collapseWhitespace = true) {
  return z
    .string()
    .max(RAW_TEXT_MAX)
    .refine((value) => serviceLength(value, collapseWhitespace) <= maximum)
    .refine((value) => !containsControlCharacters(value));
}

function crmText(maximum: number) {
  return boundedText(maximum);
}

const nameInput = z
  .strictObject({
    given: crmText(NAME_MAX).optional(),
    family: crmText(NAME_MAX).optional(),
    organization: crmText(ORGANIZATION_MAX).optional(),
    display: crmText(DISPLAY_NAME_MAX).optional()
  })
  .refine((name) =>
    [name.given, name.family, name.organization, name.display].some((field) =>
      field?.trim()
    )
  );

const contactInput = z.strictObject({
  kind: z.enum(['email', 'phone']),
  // The service trims contact values but keeps their inner whitespace.
  value: boundedText(CONTACT_VALUE_MAX, false).refine(
    (value) => value.trim() !== ''
  ),
  verified: z.boolean().optional()
});

const addressInput = z.strictObject({
  street: boundedText(STREET_MAX).refine((value) => value.trim() !== ''),
  locality: crmText(LOCALITY_MAX).optional(),
  region: crmText(REGION_MAX).optional(),
  postalCode: crmText(POSTAL_CODE_MAX).optional(),
  countryCode: z.string().regex(/^[A-Z]{2}$/u),
  label: crmText(ADDRESS_LABEL_MAX).optional()
});

const partyInput = z.strictObject({
  kind: partyKind,
  names: boundedArray(nameInput, 8),
  contactPoints: boundedArray(contactInput, 16),
  addresses: boundedArray(addressInput, 8)
});

const associationKey = z.string().regex(CRM_ASSOCIATION_KEY_PATTERN);

function containsInteractionControls(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if ((code <= 0x1f && code !== 0x0a) || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

function normalizedInteractionText(value: string): string {
  return value.normalize('NFC').replace(/\r\n?/gu, '\n');
}

const interactionTitle = z.string().refine((value) => {
  const normalized = normalizedInteractionText(value);
  const trimmed = normalized.trim();
  return (
    trimmed.length > 0 &&
    Array.from(trimmed).length <= INTERACTION_TITLE_MAX &&
    !normalized.includes('\n') &&
    !containsInteractionControls(normalized)
  );
});

const interactionBody = z.string().refine((value) => {
  const normalized = normalizedInteractionText(value);
  const trimmed = normalized.trim();
  return (
    trimmed.length > 0 &&
    Array.from(trimmed).length <= INTERACTION_BODY_MAX &&
    new TextEncoder().encode(trimmed).length <= INTERACTION_BODY_BYTES_MAX &&
    !containsInteractionControls(normalized)
  );
});

const distinctParties = (input: {
  readonly survivorPartyId: string;
  readonly loserPartyId: string;
}): boolean => input.survivorPartyId !== input.loserPartyId;

export const crmMcpInputSchemas = {
  'crm.party.list': z.strictObject({
    limit: listLimit.optional(),
    cursor: cursorSchema().optional(),
    kind: partyKind.optional(),
    state: partyState.optional()
  }),
  'crm.party.read': z.strictObject({
    partyId
  }),
  'crm.party.find-candidates': z.strictObject({
    kind: partyKind.optional(),
    contactPoints: boundedArray(contactInput, 16).optional(),
    limit: z.number().int().min(1).max(10).optional()
  }),
  'crm.party.create': z.strictObject({
    input: partyInput,
    idempotencyKey: idempotencyKeySchema
  }),
  'crm.party.update': z.strictObject({
    partyId,
    input: partyInput,
    lockVersion,
    idempotencyKey: idempotencyKeySchema
  }),
  'crm.interaction.list': z.strictObject({
    partyId,
    limit: listLimit.optional(),
    cursor: cursorSchema().optional()
  }),
  'crm.interaction.create': z.strictObject({
    partyId,
    input: z.strictObject({
      title: interactionTitle,
      body: interactionBody
    }),
    idempotencyKey: idempotencyKeySchema
  }),
  'crm.party.associations.read': z.strictObject({
    partyId
  }),
  'crm.party.tags.replace': z
    .strictObject({
      partyId,
      lockVersion,
      tagKeys: boundedArray(associationKey, TAG_MAX),
      idempotencyKey: idempotencyKeySchema
    })
    .refine((input) => new Set(input.tagKeys).size === input.tagKeys.length),
  'crm.party.relationships.replace': z
    .strictObject({
      partyId,
      lockVersion,
      relationships: boundedArray(
        z.strictObject({
          targetPartyId: partyId,
          relationType: associationKey
        }),
        RELATIONSHIP_MAX
      ),
      idempotencyKey: idempotencyKeySchema
    })
    .refine(
      (input) =>
        input.relationships.every(
          (relationship) => relationship.targetPartyId !== input.partyId
        ) &&
        new Set(
          input.relationships.map(
            (relationship) =>
              `${relationship.targetPartyId}\u0000${relationship.relationType}`
          )
        ).size === input.relationships.length
    ),
  'crm.party.merge.prepare': z
    .strictObject({
      survivorPartyId: partyId,
      loserPartyId: partyId,
      idempotencyKey: idempotencyKeySchema
    })
    .refine(distinctParties),
  'crm.party.merge.apply': z
    .strictObject({
      survivorPartyId: partyId,
      loserPartyId: partyId,
      survivorExpectedVersion: lockVersion,
      loserExpectedVersion: lockVersion,
      planHash: z.string().regex(/^[a-f0-9]{64}$/u),
      reviewToken: opaqueString(REVIEW_TOKEN_MAX),
      idempotencyKey: idempotencyKeySchema,
      operatorAttested: z.literal(true)
    })
    .refine(distinctParties)
} as const;

export type CrmMcpOperationId = keyof typeof crmMcpInputSchemas;
