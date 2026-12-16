import { z } from 'zod';
import { idempotencyKeySchema } from '@carlinacms/sveltekit/server/api/contracts';

function opaqueString(maximum: number) {
  return z
    .string()
    .min(1)
    .max(maximum)
    .refine(
      (value) => value.trim() === value && !containsControlCharacters(value)
    );
}

function containsControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

const id = opaqueString(36);
const catalogueCode = opaqueString(128).refine((value) =>
  /^[a-z][a-z0-9-]*$/u.test(value)
);
const lockVersion = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const versionLabel = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u);

export const consentMcpInputSchemas = {
  'consent.catalogue.read': z.strictObject({}),
  'consent.document.create': z.strictObject({
    id,
    code: catalogueCode,
    kind: z.enum(['terms', 'privacy-notice', 'purpose-notice', 'other']),
    enabled: z.boolean(),
    idempotencyKey: idempotencyKeySchema
  }),
  'consent.document.update': z.strictObject({
    id,
    code: catalogueCode,
    kind: z.enum(['terms', 'privacy-notice', 'purpose-notice', 'other']),
    enabled: z.boolean(),
    lockVersion,
    idempotencyKey: idempotencyKeySchema,
    operatorAttested: z.literal(true)
  }),
  'consent.document-version.create': z.strictObject({
    id,
    documentId: id,
    versionLabel,
    lockVersion,
    idempotencyKey: idempotencyKeySchema
  }),
  'consent.document-localization.save': z.strictObject({
    versionId: id,
    input: z.strictObject({
      id,
      locale: opaqueString(35),
      title: z.string().min(1).max(255),
      bodyHtml: z
        .string()
        .min(1)
        .max(1_000_000)
        .refine((value) => !value.includes('\u0000'))
    }),
    lockVersion: z.union([lockVersion, z.null()]),
    idempotencyKey: idempotencyKeySchema
  }),
  'consent.document-version.publish': z.strictObject({
    versionId: id,
    lockVersion,
    effectiveAt: z.string().datetime({ offset: true }).optional(),
    idempotencyKey: idempotencyKeySchema,
    operatorAttested: z.literal(true)
  }),
  'consent.document-version.retire': z.strictObject({
    versionId: id,
    lockVersion,
    idempotencyKey: idempotencyKeySchema,
    operatorAttested: z.literal(true)
  })
} as const;

export type ConsentMcpOperationId = keyof typeof consentMcpInputSchemas;
