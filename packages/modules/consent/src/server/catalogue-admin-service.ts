import type {
  ConsentCatalogueAdminActor,
  ConsentCatalogueAdminLocalization,
  ConsentCatalogueAdminLocalizationInput,
  ConsentCatalogueAdminPublishInput,
  ConsentCatalogueAdminResult,
  ConsentCatalogueAdminService,
  ConsentCatalogueAdminServiceOptions,
  ConsentCatalogueAdminSnapshot,
  ConsentCatalogueChanged,
  ConsentCatalogueDocumentInput,
  ConsentCatalogueRetireRequest,
  ConsentCatalogueVersionInput,
  ConsentDocumentLocalizationRecord,
  ConsentTrustedLocalizedContentInput
} from './contracts';

const INVALID = 'Consent catalogue request is invalid.';
const NOT_FOUND = 'Consent catalogue entry was not found.';
const CONFLICT = 'Consent catalogue request conflicts with current state.';
const CHANGED =
  'Consent catalogue record changed after it was read. Read it again before retrying.';
const UNAVAILABLE = 'Consent catalogue storage is unavailable.';
const VERSION_LABEL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u;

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

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function validDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function validActor(actor: ConsentCatalogueAdminActor): boolean {
  return (
    !!actor &&
    (actor.surface === 'admin' || actor.surface === 'mcp') &&
    opaque(actor.userId, 36) &&
    opaque(actor.ipAddress, 64) &&
    (actor.surface === 'mcp' || actor.credentialId === undefined) &&
    (actor.surface === 'mcp' || actor.operatorAttested === undefined) &&
    (actor.credentialId === undefined || opaque(actor.credentialId, 36)) &&
    (actor.operatorAttested === undefined || actor.operatorAttested === true)
  );
}

function invalid<T>(): ConsentCatalogueAdminResult<T> {
  return { ok: false, status: 400, code: 'invalid-input', message: INVALID };
}

function missing<T>(): ConsentCatalogueAdminResult<T> {
  return { ok: false, status: 404, code: 'not-found', message: NOT_FOUND };
}

function conflict<T>(): ConsentCatalogueAdminResult<T> {
  return { ok: false, status: 409, code: 'conflict', message: CONFLICT };
}

function changed<T>(): ConsentCatalogueAdminResult<T> {
  return {
    ok: false,
    status: 409,
    code: 'consent.changed_elsewhere',
    message: CHANGED
  };
}

/** A write's record, or the refusal that its `null` or stale answer stands for. */
function settled<T>(
  value: T | null | ConsentCatalogueChanged
): ConsentCatalogueAdminResult<T> {
  if (value === null) return conflict();
  if (
    typeof value === 'object' &&
    'outcome' in value &&
    value.outcome === 'changed'
  )
    return changed();
  return ok(value as T);
}

function unavailable<T>(): ConsentCatalogueAdminResult<T> {
  return { ok: false, status: 503, code: 'unavailable', message: UNAVAILABLE };
}

function ok<T>(data: T): ConsentCatalogueAdminResult<T> {
  return { ok: true, status: 200, data, replayed: false };
}

function documentInput(value: unknown): value is ConsentCatalogueDocumentInput {
  if (!value || typeof value !== 'object') return false;
  const input = value as ConsentCatalogueDocumentInput;
  return (
    opaque(input.id, 36) &&
    code(input.code) &&
    ['terms', 'privacy-notice', 'purpose-notice', 'other'].includes(
      input.kind
    ) &&
    typeof input.enabled === 'boolean' &&
    (input.expectedLockVersion === undefined ||
      positiveInteger(input.expectedLockVersion))
  );
}

function versionInput(value: unknown): value is ConsentCatalogueVersionInput {
  if (!value || typeof value !== 'object') return false;
  const input = value as ConsentCatalogueVersionInput;
  return (
    opaque(input.id, 36) &&
    opaque(input.documentId, 36) &&
    typeof input.versionLabel === 'string' &&
    VERSION_LABEL.test(input.versionLabel) &&
    positiveInteger(input.expectedDocumentLockVersion)
  );
}

type ValidLocalizationInput = {
  readonly id: string;
  readonly locale: string;
  readonly title: string;
  readonly bodyHtml: string;
  readonly expectedLockVersion?: number;
};

function localizationInput(
  value: ConsentCatalogueAdminLocalizationInput
): value is ValidLocalizationInput {
  return (
    !!value &&
    opaque(value.id, 36) &&
    opaque(value.locale, 35) &&
    typeof value.title === 'string' &&
    value.title.length > 0 &&
    value.title.length <= 255 &&
    typeof value.bodyHtml === 'string' &&
    value.bodyHtml.length > 0 &&
    value.bodyHtml.length <= 1_000_000 &&
    !value.bodyHtml.includes('\u0000') &&
    (value.expectedLockVersion === undefined ||
      positiveInteger(value.expectedLockVersion))
  );
}

function exactStoredLocalization(
  record: ConsentDocumentLocalizationRecord
): ConsentTrustedLocalizedContentInput {
  return Object.freeze({
    id: record.id,
    locale: record.locale,
    title: record.title,
    bodyHtml: record.bodyHtml,
    expectedLockVersion: record.lockVersion
  });
}

function freezeSnapshot(
  value: Awaited<
    ReturnType<
      ConsentCatalogueAdminServiceOptions['repository']['listCatalogue']
    >
  >
): ConsentCatalogueAdminSnapshot {
  return Object.freeze({
    documents: Object.freeze([...value.documents]),
    versions: Object.freeze([...value.versions]),
    localizations: Object.freeze(
      value.localizations.map((item): ConsentCatalogueAdminLocalization =>
        Object.freeze({
          id: item.id,
          versionId: item.versionId,
          documentCode: item.documentCode,
          versionLabel: item.versionLabel,
          locale: item.locale,
          title: item.title,
          bodyHtml: item.bodyHtml,
          lockVersion: item.lockVersion,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt
        })
      )
    ),
    purposes: Object.freeze([...value.purposes])
  });
}

/**
 * Private, UI-oriented adapter for the neutral catalogue primitive. It does
 * not register transports, change purpose policy, or activate provider gates.
 */
export function createConsentCatalogueAdminService(
  options: ConsentCatalogueAdminServiceOptions
): ConsentCatalogueAdminService {
  const resolveActiveLocales: () => readonly string[] =
    typeof options.activeLocales === 'function'
      ? options.activeLocales
      : () => options.activeLocales as readonly string[];

  const safe = async <T>(
    operation: () => Promise<ConsentCatalogueAdminResult<T>>
  ) => {
    try {
      return await operation();
    } catch {
      return unavailable<T>();
    }
  };

  const admin = (actor: ConsentCatalogueAdminActor): boolean =>
    validActor(actor);

  return Object.freeze({
    listCatalogue: (actor) =>
      !admin(actor)
        ? Promise.resolve(invalid())
        : safe(async () =>
            ok(freezeSnapshot(await options.repository.listCatalogue()))
          ),
    writeDocument: (input, actor) =>
      !admin(actor) || !documentInput(input)
        ? Promise.resolve(invalid())
        : safe(async () => {
            const written = await options.repository.writeDocument(
              input,
              actor
            );
            return settled(written);
          }),
    createDraftVersion: (input, actor) =>
      !admin(actor) || !versionInput(input)
        ? Promise.resolve(invalid())
        : safe(async () => {
            const created = await options.repository.createDraftVersion(
              input,
              actor
            );
            return settled(created);
          }),
    writeDraftLocalization: (versionId, input, actor) =>
      !admin(actor) || !opaque(versionId, 36) || !localizationInput(input)
        ? Promise.resolve(invalid())
        : safe(async () => {
            const submitted = input as ValidLocalizationInput;
            let canonical: {
              readonly title: string;
              readonly bodyHtml: string;
            };
            try {
              canonical = await options.sanitizer.sanitize({
                locale: submitted.locale,
                title: submitted.title,
                bodyHtml: submitted.bodyHtml
              });
            } catch {
              return unavailable();
            }
            if (
              !canonical ||
              !opaque(canonical.title, 255) ||
              typeof canonical.bodyHtml !== 'string' ||
              canonical.bodyHtml.length === 0 ||
              canonical.bodyHtml.length > 1_000_000 ||
              canonical.bodyHtml.includes('\u0000')
            ) {
              return unavailable();
            }
            const trusted: ConsentTrustedLocalizedContentInput = {
              id: submitted.id,
              locale: submitted.locale,
              title: canonical.title,
              bodyHtml: canonical.bodyHtml,
              ...(submitted.expectedLockVersion === undefined
                ? {}
                : { expectedLockVersion: submitted.expectedLockVersion })
            };
            const written = await options.repository.writeDraftLocalization(
              versionId,
              trusted,
              actor
            );
            return settled(written);
          }),
    publishVersion: (input: ConsentCatalogueAdminPublishInput, actor) =>
      !admin(actor) ||
      !input ||
      !opaque(input.versionId, 36) ||
      !positiveInteger(input.expectedLockVersion) ||
      (input.effectiveAt !== undefined &&
        input.effectiveAt !== null &&
        !validDate(input.effectiveAt))
        ? Promise.resolve(invalid())
        : safe(async () => {
            const submitted = input as {
              readonly versionId: string;
              readonly expectedLockVersion: number;
              readonly effectiveAt?: Date | null;
            };
            const configuredLocales = [...resolveActiveLocales()];
            if (
              configuredLocales.length === 0 ||
              configuredLocales.some((locale) => !opaque(locale, 35)) ||
              new Set(configuredLocales).size !== configuredLocales.length
            )
              return unavailable();
            const snapshot = await options.repository.listCatalogue();
            const version = snapshot.versions.find(
              (candidate) => candidate.id === submitted.versionId
            );
            if (!version) return missing();
            if (version.state !== 'draft') return conflict();
            const localizations = snapshot.localizations.filter(
              (candidate) => candidate.versionId === version.id
            );
            const byLocale = new Map<
              string,
              ConsentDocumentLocalizationRecord
            >();
            for (const localization of localizations) {
              if (byLocale.has(localization.locale)) return conflict();
              byLocale.set(localization.locale, localization);
            }
            if (!configuredLocales.every((locale) => byLocale.has(locale)))
              return conflict();
            const published = await options.repository.publishVersion(
              {
                versionId: version.id,
                actorId: actor.userId,
                expectedLockVersion: submitted.expectedLockVersion,
                ...(submitted.effectiveAt === undefined
                  ? {}
                  : { effectiveAt: submitted.effectiveAt }),
                localizations: localizations.map(exactStoredLocalization)
              },
              actor
            );
            return settled(published);
          }),
    retireVersion: (input, actor) =>
      !admin(actor) ||
      !input ||
      !opaque(input.versionId, 36) ||
      !positiveInteger(input.expectedLockVersion)
        ? Promise.resolve(invalid())
        : safe(async () => {
            const submitted = input as {
              readonly versionId: string;
              readonly expectedLockVersion: number;
            };
            const request: ConsentCatalogueRetireRequest = {
              versionId: submitted.versionId,
              actorId: actor.userId,
              expectedLockVersion: submitted.expectedLockVersion
            };
            const retired = await options.repository.retireVersion(
              request,
              actor
            );
            return settled(retired);
          })
  } satisfies ConsentCatalogueAdminService);
}

export { VERSION_LABEL as CONSENT_PUBLIC_VERSION_LABEL_PATTERN };
