import { randomUUID } from 'node:crypto';
import { fail, redirect } from '@sveltejs/kit';
import { operationContextFromEditor } from '@carlinacms/sveltekit/server/operation-context';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';
import type { ConsentCatalogueAdminSnapshot } from './contracts';

type AdminEvent = {
  readonly locals: App.Locals;
  readonly getClientAddress: () => string;
  readonly request: Request;
};

type OperationResult<T> = {
  readonly ok: boolean;
  readonly status: number;
  readonly data?: T;
  readonly message?: string;
};

function adminContext(event: Pick<AdminEvent, 'locals' | 'getClientAddress'>) {
  return operationContextFromEditor(
    requireAdmin(event.locals),
    event.getClientAddress(),
    'admin'
  );
}

function value(form: FormData, name: string): string {
  const item = form.get(name);
  return typeof item === 'string' ? item : '';
}

function recoveryValue(form: FormData, name: string, maximum: number): string {
  return [...value(form, name)].slice(0, maximum + 1).join('');
}

function recovery(form: FormData, action: string) {
  return Object.freeze({
    action,
    documentId: recoveryValue(form, 'documentId', 36),
    documentCode: recoveryValue(form, 'documentCode', 128),
    versionId: recoveryValue(form, 'versionId', 36),
    versionLabel: recoveryValue(form, 'versionLabel', 64),
    localizationId: recoveryValue(form, 'localizationId', 36),
    locale: recoveryValue(form, 'locale', 35),
    title: recoveryValue(form, 'title', 255),
    bodyHtml: recoveryValue(form, 'bodyHtml', 10_000),
    kind: recoveryValue(form, 'kind', 24),
    enabled: form.has('enabled')
  });
}

function safeMessage(status: number, action: string): string {
  if (status === 409)
    return `The catalogue changed before ${action}. Reload and review the current version.`;
  if (status === 503)
    return 'Consent catalogue storage is temporarily unavailable.';
  return `Check the ${action} fields and try again.`;
}

function selectionDestination(form: FormData): string {
  const query = new URLSearchParams();
  const documentCode = value(form, 'documentCode');
  const versionId = value(form, 'versionId');
  if (documentCode) query.set('document', documentCode);
  if (versionId) query.set('version', versionId);
  const serialized = query.toString();
  return serialized ? `/admin/consent?${serialized}` : '/admin/consent';
}

async function invoke(
  registry: ServerOperationRegistry,
  event: Pick<AdminEvent, 'locals' | 'getClientAddress'>,
  id: string,
  input: unknown
) {
  return registry.invoke<OperationResult<unknown>>(
    id,
    input,
    adminContext(event)
  );
}

async function mutation(
  event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'request'>,
  registry: ServerOperationRegistry,
  id: string,
  action: string,
  input: (form: FormData) => unknown,
  confirmation?: string
) {
  const form = await event.request.formData();
  if (confirmation && value(form, 'confirmation') !== confirmation) {
    return fail(400, {
      success: false,
      message: `Confirm ${action} before continuing.`,
      values: recovery(form, action)
    });
  }
  const result = await invoke(registry, event, id, input(form));
  if (!result.ok) {
    return fail(result.status, {
      success: false,
      message: safeMessage(result.status, action),
      values: recovery(form, action)
    });
  }
  redirect(303, selectionDestination(form));
}

export async function loadAdminConsent(
  event: Pick<AdminEvent, 'locals' | 'getClientAddress'>,
  registry: ServerOperationRegistry,
  activeLocales: readonly string[]
) {
  const result = await registry.invoke<
    OperationResult<ConsentCatalogueAdminSnapshot>
  >('consent.catalogue.read', {}, adminContext(event));
  const emptyCatalogue: ConsentCatalogueAdminSnapshot = {
    documents: [],
    versions: [],
    localizations: [],
    purposes: []
  };
  const catalogue = result.ok && result.data ? result.data : emptyCatalogue;
  return {
    catalogue,
    activeLocales,
    error:
      result.ok && result.data
        ? undefined
        : safeMessage(result.status, 'catalogue loading')
  };
}

export function createConsentAdminActions(
  registry: ServerOperationRegistry,
  idFactory: () => string = randomUUID
) {
  return {
    createDocument: (
      event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'request'>
    ) =>
      mutation(
        event,
        registry,
        'consent.document.create',
        'document creation',
        (form) => ({
          id: idFactory(),
          code: value(form, 'documentCode'),
          kind: value(form, 'kind'),
          enabled: form.has('enabled')
        })
      ),
    updateDocument: (
      event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'request'>
    ) =>
      mutation(
        event,
        registry,
        'consent.document.update',
        'document update',
        (form) => ({
          id: value(form, 'documentId'),
          code: value(form, 'documentCode'),
          kind: value(form, 'kind'),
          enabled: form.has('enabled'),
          lockVersion: Number(value(form, 'lockVersion'))
        })
      ),
    createVersion: (
      event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'request'>
    ) =>
      mutation(
        event,
        registry,
        'consent.document-version.create',
        'draft version creation',
        (form) => ({
          id: idFactory(),
          documentId: value(form, 'documentId'),
          versionLabel: value(form, 'versionLabel'),
          lockVersion: Number(value(form, 'lockVersion'))
        })
      ),
    saveLocalization: (
      event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'request'>
    ) =>
      mutation(
        event,
        registry,
        'consent.document-localization.save',
        'localized draft save',
        (form) => ({
          versionId: value(form, 'versionId'),
          input: {
            id: value(form, 'localizationId') || idFactory(),
            locale: value(form, 'locale'),
            title: value(form, 'title'),
            bodyHtml: value(form, 'bodyHtml')
          },
          lockVersion:
            value(form, 'lockVersion') === ''
              ? null
              : Number(value(form, 'lockVersion'))
        })
      ),
    publishVersion: (
      event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'request'>
    ) =>
      mutation(
        event,
        registry,
        'consent.document-version.publish',
        'publication',
        (form) => ({
          versionId: value(form, 'versionId'),
          lockVersion: Number(value(form, 'lockVersion'))
        }),
        'publish'
      ),
    retireVersion: (
      event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'request'>
    ) =>
      mutation(
        event,
        registry,
        'consent.document-version.retire',
        'retirement',
        (form) => ({
          versionId: value(form, 'versionId'),
          lockVersion: Number(value(form, 'lockVersion'))
        }),
        'retire'
      )
  };
}
