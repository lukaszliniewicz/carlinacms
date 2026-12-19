import {
  computeConsentContentHash,
  type ConsentCatalogueChanged,
  type ConsentCatalogueDocumentInput,
  type ConsentCataloguePublishRequest,
  type ConsentCatalogueRepository,
  type ConsentCatalogueResult,
  type ConsentCatalogueService,
  type ConsentCatalogueServiceOptions,
  type ConsentCatalogueVersionInput,
  type ConsentDocumentLocalizationRecord,
  type ConsentPurposeInput,
  type ConsentTrustedLocalizedContentInput
} from './contracts';

const INVALID = 'Consent catalogue request is invalid.';
const NOT_FOUND = 'Consent catalogue entry was not found.';
const CONFLICT = 'Consent catalogue request conflicts with current state.';
const CHANGED =
  'Consent catalogue record changed after it was read. Read it again before retrying.';
const UNAVAILABLE = 'Consent catalogue storage is unavailable.';

function opaque(value: unknown, max: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= max &&
    value.trim() === value &&
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    !/[\u0000-\u001f\u007f]/u.test(value)
  );
}

function code(value: unknown, max = 128): value is string {
  return opaque(value, max) && /^[a-z][a-z0-9-]*$/u.test(value);
}

function messageKey(value: unknown): value is string {
  return opaque(value, 128) && /^[A-Za-z][A-Za-z0-9._-]*$/u.test(value);
}

function date(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

/** The service deliberately accepts trusted, already-sanitized canonical HTML. */
function trustedContent(
  value: unknown
): value is ConsentTrustedLocalizedContentInput {
  if (!value || typeof value !== 'object') return false;
  const item = value as ConsentTrustedLocalizedContentInput;
  return (
    opaque(item.id, 36) &&
    opaque(item.locale, 35) &&
    opaque(item.title, 255) &&
    typeof item.bodyHtml === 'string' &&
    item.bodyHtml.length > 0 &&
    item.bodyHtml.length <= 1_000_000 &&
    !item.bodyHtml.includes('\u0000') &&
    (item.expectedLockVersion === undefined ||
      (Number.isSafeInteger(item.expectedLockVersion) &&
        item.expectedLockVersion > 0))
  );
}

function result<T>(
  value: T | null | ConsentCatalogueChanged
): ConsentCatalogueResult<T> {
  if (value === null)
    return { ok: false, status: 409, code: 'conflict', message: CONFLICT };
  if (
    typeof value === 'object' &&
    'outcome' in value &&
    value.outcome === 'changed'
  )
    return {
      ok: false,
      status: 409,
      code: 'consent.changed_elsewhere',
      message: CHANGED
    };
  return { ok: true, status: 200, data: value as T, replayed: false };
}

function invalid<T>(): ConsentCatalogueResult<T> {
  return { ok: false, status: 400, code: 'invalid-input', message: INVALID };
}

async function safe<T>(
  operation: () => Promise<ConsentCatalogueResult<T>>
): Promise<ConsentCatalogueResult<T>> {
  try {
    return await operation();
  } catch {
    return {
      ok: false,
      status: 503,
      code: 'unavailable',
      message: UNAVAILABLE
    };
  }
}

function documentInput(value: unknown): value is ConsentCatalogueDocumentInput {
  if (!value || typeof value !== 'object') return false;
  const item = value as ConsentCatalogueDocumentInput;
  return (
    opaque(item.id, 36) &&
    code(item.code) &&
    ['terms', 'privacy-notice', 'purpose-notice', 'other'].includes(
      item.kind
    ) &&
    typeof item.enabled === 'boolean' &&
    (item.expectedLockVersion === undefined ||
      (Number.isSafeInteger(item.expectedLockVersion) &&
        item.expectedLockVersion > 0))
  );
}

function versionInput(value: unknown): value is ConsentCatalogueVersionInput {
  if (!value || typeof value !== 'object') return false;
  const item = value as ConsentCatalogueVersionInput;
  return (
    opaque(item.id, 36) &&
    opaque(item.documentId, 36) &&
    opaque(item.versionLabel, 64) &&
    Number.isSafeInteger(item.expectedDocumentLockVersion) &&
    item.expectedDocumentLockVersion > 0
  );
}

function purposeInput(value: unknown): value is ConsentPurposeInput {
  if (!value || typeof value !== 'object') return false;
  const item = value as ConsentPurposeInput;
  return (
    opaque(item.id, 36) &&
    code(item.code) &&
    code(item.categoryCode, 64) &&
    code(item.policyCode, 64) &&
    messageKey(item.labelMessageKey) &&
    (item.descriptionMessageKey === undefined ||
      item.descriptionMessageKey === null ||
      messageKey(item.descriptionMessageKey)) &&
    typeof item.active === 'boolean' &&
    Number.isSafeInteger(item.sortOrder) &&
    (item.expectedLockVersion === undefined ||
      (Number.isSafeInteger(item.expectedLockVersion) &&
        item.expectedLockVersion > 0))
  );
}

function publishInput(value: unknown): value is ConsentCataloguePublishRequest {
  if (!value || typeof value !== 'object') return false;
  const item = value as ConsentCataloguePublishRequest;
  if (
    !opaque(item.versionId, 36) ||
    !opaque(item.actorId, 120) ||
    !Number.isSafeInteger(item.expectedLockVersion) ||
    item.expectedLockVersion < 1 ||
    (item.effectiveAt !== undefined &&
      item.effectiveAt !== null &&
      !date(item.effectiveAt)) ||
    !Array.isArray(item.localizations) ||
    item.localizations.length === 0 ||
    !item.localizations.every(trustedContent)
  )
    return false;
  const locales = new Set(
    item.localizations.map((localization) => localization.locale)
  );
  return locales.size === item.localizations.length;
}

export function createConsentCatalogueService(
  options: ConsentCatalogueServiceOptions
): ConsentCatalogueService {
  const repository: ConsentCatalogueRepository = options.repository;
  const service: ConsentCatalogueService = {
    listCatalogue: () =>
      safe(async () => ({
        ok: true,
        status: 200,
        data: await repository.listCatalogue(),
        replayed: false
      })),
    readDocument: (documentCode) => {
      if (!code(documentCode)) return Promise.resolve(invalid());
      return safe(async () => {
        const value = await repository.readDocument(documentCode as never);
        return value
          ? { ok: true, status: 200, data: value, replayed: false }
          : { ok: false, status: 404, code: 'not-found', message: NOT_FOUND };
      });
    },
    writeDocument: (input) =>
      documentInput(input)
        ? safe(async () => result(await repository.writeDocument(input)))
        : Promise.resolve(invalid()),
    createDraftVersion: (input) =>
      versionInput(input)
        ? safe(async () => result(await repository.createDraftVersion(input)))
        : Promise.resolve(invalid()),
    writeDraftLocalization: (versionId, input) =>
      !opaque(versionId, 36) || !trustedContent(input)
        ? Promise.resolve(invalid())
        : safe(async () =>
            result(await repository.writeDraftLocalization(versionId, input))
          ),
    publishVersion: (request) =>
      !publishInput(request)
        ? Promise.resolve(invalid())
        : safe(async () => result(await repository.publishVersion(request))),
    retireVersion: (request) =>
      !request ||
      !opaque(request.versionId, 36) ||
      !opaque(request.actorId, 120) ||
      !Number.isSafeInteger(request.expectedLockVersion) ||
      request.expectedLockVersion < 1
        ? Promise.resolve(invalid())
        : safe(async () => result(await repository.retireVersion(request))),
    writePurpose: (input) =>
      purposeInput(input)
        ? safe(async () => result(await repository.writePurpose(input)))
        : Promise.resolve(invalid())
  };
  return Object.freeze(service);
}

/** Guards repository implementations against accidentally trusting forged snapshots. */
export function isExactConsentLocalization(
  record: ConsentDocumentLocalizationRecord
): boolean {
  return computeConsentContentHash(record) === record.contentHash;
}
