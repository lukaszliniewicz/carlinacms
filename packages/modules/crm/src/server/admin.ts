import { randomUUID } from 'node:crypto';
import { fail, redirect } from '@sveltejs/kit';
import { operationContextFromEditor } from '@carlinacms/sveltekit/server/operation-context';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';
import { privateDomainBounds } from '@carlinacms/core/private-domain-capabilities';
import type { CrmAdminPartyInput } from './admin-contracts';
import type { CrmMergePreview } from './merge-contracts';

type AdminEvent = {
  readonly locals: App.Locals;
  readonly getClientAddress: () => string;
  readonly request: Request;
  readonly url: URL;
};

type CrmOperationResult<T> = {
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

function values(data: FormData, name: string): string[] {
  return data
    .getAll(name)
    .map((value) => (typeof value === 'string' ? value : ''));
}

function rawOptional(
  values: readonly string[],
  index: number
): string | undefined {
  const value = values[index];
  return value === '' ? undefined : value;
}

export interface CrmAdminSubmittedDraft {
  readonly kind: 'person' | 'organization';
  readonly names: readonly {
    readonly given: string;
    readonly family: string;
    readonly organization: string;
    readonly display: string;
  }[];
  readonly contactPoints: readonly {
    readonly kind: 'email' | 'phone';
    readonly value: string;
    readonly verified: boolean;
  }[];
  readonly addresses: readonly {
    readonly street: string;
    readonly locality: string;
    readonly region: string;
    readonly postalCode: string;
    readonly countryCode: string;
    readonly label: string;
  }[];
  /**
   * Some submitted data exceeded the bounded recovery envelope. Retained
   * fields/collections keep one item or Unicode code point past the domain maximum,
   * so an unchanged retry remains invalid instead of persisting clipped data.
   */
  readonly recoveryTruncated?: true;
}

export interface CrmAdminSubmittedFormValues extends CrmAdminSubmittedDraft {
  /** Present only on a failed create so the same server-issued request can retry. */
  readonly createRequestId?: string;
}

export interface CrmAdminSubmittedNoteValues {
  readonly partyId: string;
  readonly title: string;
  readonly body: string;
  readonly interactionRequestId?: string;
  readonly recoveryTruncated?: true;
}

export interface CrmAdminSubmittedTagValues {
  readonly partyId: string;
  readonly lockVersion: number;
  readonly tagKeys: readonly string[];
  readonly recoveryTruncated?: true;
  /** The native controls cannot prove they represent the invalid submission exactly. */
  readonly recoveryRequiresReview?: true;
}

export interface CrmAdminSubmittedRelationshipValues {
  readonly partyId: string;
  readonly lockVersion: number;
  readonly relationships: readonly {
    readonly targetPartyId: string;
    readonly relationType: string;
  }[];
  readonly recoveryTruncated?: true;
  /** The native controls cannot prove they represent the invalid submission exactly. */
  readonly recoveryRequiresReview?: true;
}

/** Safe retry choices only; merge receipts and fingerprints never survive a failed action. */
export interface CrmAdminSubmittedMergeValues {
  readonly selectedPartyId: string;
  readonly candidatePartyId: string;
  readonly survivorChoice: 'selected' | 'candidate';
  readonly prepareRequestId?: string;
}

/**
 * A retry-safe, browser-renderable draft. This is deliberately bounded and
 * typed before it crosses the action response boundary; it contains neither
 * source keys (except a retry create request token), lookup material, nor any
 * provider/SQL error detail.
 */
export function crmSubmittedDraftFromForm(
  data: FormData
): CrmAdminSubmittedDraft {
  let recoveryTruncated = false;
  const recoveryRows = (name: string, domainMaximum: number): string[] => {
    const submitted = values(data, name);
    const recoveryMaximum = domainMaximum + 1;
    if (submitted.length > recoveryMaximum) recoveryTruncated = true;
    return submitted.slice(0, recoveryMaximum);
  };
  const recoveryText = (
    value: string | undefined,
    domainMaximum: number
  ): string => {
    const submitted = value ?? '';
    const recoveryMaximum = domainMaximum + 1;
    const retained: string[] = [];
    for (const point of submitted) {
      if (retained.length >= recoveryMaximum) {
        recoveryTruncated = true;
        break;
      }
      retained.push(point);
    }
    return retained.join('');
  };
  const kind = data.get('kind') === 'organization' ? 'organization' : 'person';
  const nameGiven = recoveryRows('nameGiven', privateDomainBounds.partyNames);
  const nameFamily = recoveryRows('nameFamily', privateDomainBounds.partyNames);
  const nameOrganization = recoveryRows(
    'nameOrganization',
    privateDomainBounds.partyNames
  );
  const nameDisplay = recoveryRows(
    'nameDisplay',
    privateDomainBounds.partyNames
  );
  const contactKind = recoveryRows(
    'contactKind',
    privateDomainBounds.contactPoints
  );
  const contactValue = recoveryRows(
    'contactValue',
    privateDomainBounds.contactPoints
  );
  const addressStreet = recoveryRows(
    'addressStreet',
    privateDomainBounds.addresses
  );
  const addressLocality = recoveryRows(
    'addressLocality',
    privateDomainBounds.addresses
  );
  const addressRegion = recoveryRows(
    'addressRegion',
    privateDomainBounds.addresses
  );
  const addressPostalCode = recoveryRows(
    'addressPostalCode',
    privateDomainBounds.addresses
  );
  const addressCountryCode = recoveryRows(
    'addressCountryCode',
    privateDomainBounds.addresses
  );
  const addressLabel = recoveryRows(
    'addressLabel',
    privateDomainBounds.addresses
  );
  const names = Array.from(
    {
      length: Math.max(
        nameGiven.length,
        nameFamily.length,
        nameOrganization.length,
        nameDisplay.length
      )
    },
    (_, index) => ({
      given: recoveryText(nameGiven[index], 120),
      family: recoveryText(nameFamily[index], 120),
      organization: recoveryText(nameOrganization[index], 180),
      display: recoveryText(nameDisplay[index], 240)
    })
  );
  const contactPoints = Array.from(
    {
      length: Math.max(contactKind.length, contactValue.length)
    },
    (_, index) => ({
      kind:
        contactKind[index] === 'phone'
          ? ('phone' as const)
          : ('email' as const),
      value: recoveryText(contactValue[index], 500),
      verified: String(data.get(`contactVerified-${index}`) ?? '') === 'true'
    })
  );
  const addresses = Array.from(
    {
      length: Math.max(
        addressStreet.length,
        addressLocality.length,
        addressRegion.length,
        addressPostalCode.length,
        addressCountryCode.length,
        addressLabel.length
      )
    },
    (_, index) => ({
      street: recoveryText(addressStreet[index], 255),
      locality: recoveryText(addressLocality[index], 120),
      region: recoveryText(addressRegion[index], 120),
      postalCode: recoveryText(addressPostalCode[index], 32),
      countryCode: recoveryText(addressCountryCode[index], 2),
      label: recoveryText(addressLabel[index], 120)
    })
  );
  return {
    kind,
    names,
    contactPoints,
    addresses,
    ...(recoveryTruncated ? { recoveryTruncated: true as const } : {})
  };
}

/** Parse the repeated accessible form controls without trusting browser state. */
export function crmPartyInputFromForm(data: FormData): CrmAdminPartyInput {
  // This deliberately does *not* reuse the bounded response draft above.
  // Operation input must reach the domain normalizer intact so over-limit data
  // is rejected rather than silently truncated and persisted.
  const nameGiven = values(data, 'nameGiven');
  const nameFamily = values(data, 'nameFamily');
  const nameOrganization = values(data, 'nameOrganization');
  const nameDisplay = values(data, 'nameDisplay');
  const contactKind = values(data, 'contactKind');
  const contactValue = values(data, 'contactValue');
  const addressStreet = values(data, 'addressStreet');
  const addressLocality = values(data, 'addressLocality');
  const addressRegion = values(data, 'addressRegion');
  const addressPostalCode = values(data, 'addressPostalCode');
  const addressCountryCode = values(data, 'addressCountryCode');
  const addressLabel = values(data, 'addressLabel');
  return {
    kind: data.get('kind') ?? 'person',
    names: Array.from(
      {
        length: Math.max(
          nameGiven.length,
          nameFamily.length,
          nameOrganization.length,
          nameDisplay.length
        )
      },
      (_, index) => ({
        given: rawOptional(nameGiven, index),
        family: rawOptional(nameFamily, index),
        organization: rawOptional(nameOrganization, index),
        display: rawOptional(nameDisplay, index)
      })
    ),
    contactPoints: Array.from(
      { length: Math.max(contactKind.length, contactValue.length) },
      (_, index) => ({
        kind: rawOptional(contactKind, index),
        value: rawOptional(contactValue, index),
        verified: String(data.get(`contactVerified-${index}`) ?? '') === 'true'
      })
    ),
    addresses: Array.from(
      {
        length: Math.max(
          addressStreet.length,
          addressLocality.length,
          addressRegion.length,
          addressPostalCode.length,
          addressCountryCode.length,
          addressLabel.length
        )
      },
      (_, index) => ({
        street: rawOptional(addressStreet, index),
        locality: rawOptional(addressLocality, index),
        region: rawOptional(addressRegion, index),
        postalCode: rawOptional(addressPostalCode, index),
        countryCode: rawOptional(addressCountryCode, index),
        label: rawOptional(addressLabel, index)
      })
    )
  };
}

function retryCreateRequestId(data: FormData): string | undefined {
  const value = data.get('createRequestId');
  if (
    typeof value !== 'string' ||
    value.length < 1 ||
    value.length > 128 ||
    value.trim() !== value ||
    // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
    /[\u0000-\u001f\u007f]/u.test(value)
  )
    return undefined;
  return value;
}

function retryInteractionRequestId(data: FormData): string | undefined {
  const value = data.get('interactionRequestId');
  if (
    typeof value !== 'string' ||
    value.length < 1 ||
    value.length > 128 ||
    value.trim() !== value ||
    // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
    /[\u0000-\u001f\u007f]/u.test(value)
  )
    return undefined;
  return value;
}

function retryPartyId(data: FormData): string {
  const value = data.get('partyId');
  if (
    typeof value !== 'string' ||
    value.length < 1 ||
    value.length > 36 ||
    value.trim() !== value ||
    // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
    /[\u0000-\u001f\u007f]/u.test(value)
  )
    return '';
  return value;
}

function mergeChoicesFromForm(data: FormData): CrmAdminSubmittedMergeValues {
  const prepareRequestId = retryMergeRequestId(data, 'mergePrepareRequestId');
  return {
    selectedPartyId: retryPartyIdFrom(data, 'selectedPartyId'),
    candidatePartyId: retryPartyIdFrom(data, 'candidatePartyId'),
    survivorChoice:
      data.get('survivorChoice') === 'candidate' ? 'candidate' : 'selected',
    ...(prepareRequestId ? { prepareRequestId } : {})
  };
}

function retryPartyIdFrom(data: FormData, name: string): string {
  const value = data.get(name);
  if (
    typeof value !== 'string' ||
    value.length < 1 ||
    value.length > 36 ||
    value.trim() !== value ||
    // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
    /[\u0000-\u001f\u007f]/u.test(value)
  )
    return '';
  return value;
}

function retryMergeRequestId(data: FormData, name: string): string | undefined {
  const value = data.get(name);
  if (
    typeof value !== 'string' ||
    value.length < 8 ||
    value.length > 120 ||
    !/^[A-Za-z0-9._:-]+$/u.test(value)
  )
    return undefined;
  return value;
}

export function crmInteractionInputFromForm(data: FormData): {
  title: unknown;
  body: unknown;
} {
  return {
    title: data.get('interactionTitle') ?? '',
    body: data.get('interactionBody') ?? ''
  };
}

export function crmSubmittedNoteFromForm(
  data: FormData
): CrmAdminSubmittedNoteValues {
  let recoveryTruncated = false;
  const recoverText = (
    value: FormDataEntryValue | null,
    maximum: number,
    maxBytes?: number
  ): string => {
    const submitted = typeof value === 'string' ? value : '';
    const retained: string[] = [];
    let bytes = 0;
    const byteLimit =
      maxBytes === undefined ? Number.POSITIVE_INFINITY : maxBytes + 4;
    // Iterate lazily and stop at the recovery boundary. Array.from(submitted)
    // would allocate the entire attacker-controlled value before bounding it.
    for (const point of submitted) {
      if (retained.length >= maximum + 1) {
        recoveryTruncated = true;
        break;
      }
      const pointBytes = Buffer.byteLength(point, 'utf8');
      if (bytes + pointBytes > byteLimit) {
        recoveryTruncated = true;
        break;
      }
      retained.push(point);
      bytes += pointBytes;
    }
    return retained.join('');
  };
  const requestId = retryInteractionRequestId(data);
  return {
    partyId: retryPartyId(data),
    title: recoverText(data.get('interactionTitle'), 255),
    body: recoverText(data.get('interactionBody'), 12_000, 60_000),
    ...(requestId ? { interactionRequestId: requestId } : {}),
    ...(recoveryTruncated ? { recoveryTruncated: true as const } : {})
  };
}

function recoverAssociationToken(
  value: FormDataEntryValue | null,
  maximum: number,
  mark: () => void
): string {
  const submitted = typeof value === 'string' ? value : '';
  const retained: string[] = [];
  for (const point of submitted) {
    if (retained.length >= maximum + 1) {
      mark();
      break;
    }
    retained.push(point);
  }
  return retained.join('');
}

function boundedFormValues(
  data: FormData,
  name: string,
  maximum: number
): { readonly items: string[]; readonly overflow: boolean } {
  const items: string[] = [];
  let overflow = false;
  for (const [entryName, entryValue] of data.entries()) {
    if (entryName !== name) continue;
    if (items.length >= maximum + 1) {
      overflow = true;
      break;
    }
    items.push(typeof entryValue === 'string' ? entryValue : '');
  }
  return { items, overflow };
}

function associationVersion(data: FormData): number {
  const value = data.get('lockVersion');
  if (typeof value !== 'string' || !/^\d+$/u.test(value)) return 0;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : 0;
}

function associationRecoveryWasReviewed(data: FormData): boolean {
  return (
    data.get('associationRecoveryRequired') !== 'true' ||
    data.get('associationRecoveryReviewed') === 'true'
  );
}

export function crmSubmittedTagsFromForm(
  data: FormData
): CrmAdminSubmittedTagValues {
  let recoveryTruncated = false;
  const mark = () => {
    recoveryTruncated = true;
  };
  const submitted = boundedFormValues(data, 'tagKey', 32);
  if (submitted.overflow) recoveryTruncated = true;
  const tagKeys = submitted.items.map((value) =>
    recoverAssociationToken(value, 64, mark)
  );
  return {
    partyId: retryPartyId(data),
    lockVersion: associationVersion(data),
    tagKeys,
    ...(recoveryTruncated ? { recoveryTruncated: true as const } : {})
  };
}

export function crmSubmittedRelationshipsFromForm(
  data: FormData
): CrmAdminSubmittedRelationshipValues {
  let recoveryTruncated = false;
  const mark = () => {
    recoveryTruncated = true;
  };
  const targets = boundedFormValues(data, 'relationshipTargetPartyId', 64);
  const types = boundedFormValues(data, 'relationshipType', 64);
  const count = Math.max(targets.items.length, types.items.length);
  if (targets.overflow || types.overflow) recoveryTruncated = true;
  const relationships = Array.from({ length: count }, (_, index) => ({
    targetPartyId: recoverAssociationToken(
      targets.items[index] ?? '',
      36,
      mark
    ),
    relationType: recoverAssociationToken(types.items[index] ?? '', 64, mark)
  }));
  return {
    partyId: retryPartyId(data),
    lockVersion: associationVersion(data),
    relationships,
    ...(recoveryTruncated ? { recoveryTruncated: true as const } : {})
  };
}

function failedValues(
  data: FormData,
  includeCreateRequestId = false
): CrmAdminSubmittedFormValues {
  const draft = crmSubmittedDraftFromForm(data);
  const createRequestId = includeCreateRequestId
    ? retryCreateRequestId(data)
    : undefined;
  return createRequestId ? { ...draft, createRequestId } : draft;
}

type CrmAdminActionKind =
  | 'create'
  | 'update'
  | 'candidates'
  | 'interaction'
  | 'tags'
  | 'relationships'
  | 'merge-prepare'
  | 'merge-apply';

function safeFailureMessage(
  status: number,
  action: CrmAdminActionKind
): string {
  if (status === 400) {
    return action === 'candidates'
      ? 'Enter valid contact details before checking exact matches.'
      : action === 'interaction'
        ? 'Check the note title and body and correct the invalid values.'
        : action === 'tags'
          ? 'Choose valid catalogue tags before saving.'
          : action === 'relationships'
            ? 'Choose valid relationship types and active parties before saving.'
            : action === 'merge-prepare' || action === 'merge-apply'
              ? 'Review the selected active CRM parties before continuing.'
              : 'Check the CRM fields and correct the invalid values.';
  }
  if (status === 404)
    return action === 'interaction'
      ? 'This CRM party no longer exists or is not active. Reload the directory.'
      : action === 'tags' || action === 'relationships'
        ? 'This CRM party no longer exists or is not active. Reload the directory.'
        : action === 'merge-prepare' || action === 'merge-apply'
          ? 'A selected CRM party no longer exists or is not active. Reload the directory.'
          : 'This CRM record no longer exists. Reload the directory.';
  if (status === 409) {
    return action === 'create'
      ? 'This create request is no longer current. Reload the form before retrying.'
      : action === 'interaction'
        ? 'This note request is no longer current. Reload the party before retrying.'
        : action === 'tags' || action === 'relationships'
          ? 'This party changed. Reload it before saving associations.'
          : action === 'merge-prepare' || action === 'merge-apply'
            ? 'This merge review is no longer current. Reload the directory and review the parties again.'
            : 'This record changed or is not editable. Reload it before saving.';
  }
  if (
    status === 413 &&
    (action === 'merge-prepare' || action === 'merge-apply')
  ) {
    return 'This merge exceeds the supported CRM record limits. Rectify the parties before reviewing it again.';
  }
  if (status === 503)
    return 'CRM is temporarily unavailable. Your entered values have been preserved.';
  return 'The CRM action is not available.';
}

function actionResult<T>(
  result: CrmOperationResult<T>,
  message: string,
  values: CrmAdminSubmittedFormValues,
  action: CrmAdminActionKind,
  preserveOnSuccess = false
) {
  return result.ok
    ? {
        success: true,
        message,
        data: result.data,
        ...(preserveOnSuccess ? { values } : {})
      }
    : fail(result.status, {
        success: false,
        message: safeFailureMessage(result.status, action),
        values
      });
}

/**
 * A page size from the query string. The list operations take a number, as
 * an agent sends it, so a decimal string becomes one; anything else passes
 * through for the service to refuse with its own message.
 */
function pageSizeParam(value: string | null): number | string | undefined {
  if (!value) return undefined;
  return /^[0-9]{1,4}$/u.test(value) ? Number(value) : value;
}

/**
 * Installation route adapter. It authorizes before every registry invocation;
 * it never reaches the CRM repository or database directly.
 */
export async function loadAdminCrm(
  event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'url'>,
  registry: ServerOperationRegistry,
  createRequestId: () => string = randomUUID,
  interactionRequestId: () => string = randomUUID,
  mergePrepareRequestId: () => string = randomUUID
) {
  const context = adminContext(event);
  const page = await registry.invoke<CrmOperationResult<unknown>>(
    'crm.party.list',
    {
      limit: pageSizeParam(event.url.searchParams.get('limit')),
      kind: event.url.searchParams.get('kind') || undefined,
      state: event.url.searchParams.get('state') || undefined,
      cursor: event.url.searchParams.get('cursor') || undefined
    },
    context
  );
  const partyId = event.url.searchParams.get('partyId') || undefined;
  const selected = partyId
    ? await registry.invoke<CrmOperationResult<unknown>>(
        'crm.party.read',
        { partyId },
        context
      )
    : undefined;
  const interactions =
    selected?.ok &&
    (selected.data as { state?: string } | undefined)?.state === 'active'
      ? await registry.invoke<CrmOperationResult<unknown>>(
          'crm.interaction.list',
          {
            partyId,
            limit: pageSizeParam(
              event.url.searchParams.get('interactionLimit')
            ),
            cursor: event.url.searchParams.get('interactionCursor') || undefined
          },
          context
        )
      : undefined;
  const associations =
    selected?.ok &&
    (selected.data as { state?: string } | undefined)?.state === 'active'
      ? await registry.invoke<CrmOperationResult<unknown>>(
          'crm.party.associations.read',
          { partyId },
          context
        )
      : undefined;
  const selectedData = selected?.ok
    ? (selected.data as { state?: string; kind?: string; id?: string })
    : undefined;
  // This is a deliberate second private projection. It is active-only and
  // same-kind, so the merge chooser never hydrates restricted, anonymized, or
  // already merged records.
  const mergeCandidates =
    selectedData?.state === 'active' &&
    (selectedData.kind === 'person' || selectedData.kind === 'organization')
      ? await registry.invoke<CrmOperationResult<unknown>>(
          'crm.party.list',
          { limit: 50, kind: selectedData.kind, state: 'active' },
          context
        )
      : undefined;
  return {
    page: page.ok ? page.data : { items: [] },
    selected: selected?.ok ? selected.data : undefined,
    interactions: interactions?.ok ? interactions.data : { items: [] },
    interactionError:
      interactions?.ok === false ? interactions.message : undefined,
    associations: associations?.ok ? associations.data : undefined,
    associationError:
      associations?.ok === false ? associations.message : undefined,
    mergeCandidates: mergeCandidates?.ok
      ? ((mergeCandidates.data as { items?: readonly unknown[] } | undefined)
          ?.items ?? [])
      : [],
    error: page.ok
      ? selected?.ok === false
        ? selected.message
        : undefined
      : page.message,
    filters: {
      kind: event.url.searchParams.get('kind') || undefined,
      state: event.url.searchParams.get('state') || undefined,
      limit: event.url.searchParams.get('limit') || undefined
    },
    createRequestId: createRequestId(),
    interactionRequestId: interactionRequestId(),
    mergePrepareRequestId: mergePrepareRequestId()
  };
}

export function createCrmAdminActions(
  registry: ServerOperationRegistry,
  mergeRequestId: () => string = randomUUID
) {
  return {
    create: async (
      event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'request'>
    ) => {
      const form = await event.request.formData();
      const input = crmPartyInputFromForm(form);
      const result = await registry.invoke<
        CrmOperationResult<{ partyId: string }>
      >(
        'crm.party.create',
        { input, createRequestId: String(form.get('createRequestId') ?? '') },
        adminContext(event)
      );
      if (!result.ok) {
        return fail(result.status, {
          success: false,
          message: safeFailureMessage(result.status, 'create'),
          values: failedValues(form, true)
        });
      }
      // PRG makes the selected record and the next server-issued create key
      // come from a fresh loader render rather than reusing a submitted key.
      if (!result.data?.partyId)
        throw new Error('CRM create operation returned no party id.');
      redirect(
        303,
        `/admin/crm?partyId=${encodeURIComponent(result.data.partyId)}`
      );
    },
    update: async (
      event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'request'>
    ) => {
      const form = await event.request.formData();
      const values = failedValues(form);
      const result = await registry.invoke<
        CrmOperationResult<{ partyId: string }>
      >(
        'crm.party.update',
        {
          partyId: String(form.get('partyId') ?? ''),
          lockVersion: Number(form.get('lockVersion')),
          input: crmPartyInputFromForm(form)
        },
        adminContext(event)
      );
      return actionResult(result, 'CRM record saved.', values, 'update');
    },
    findCandidates: async (
      event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'request'>
    ) => {
      const form = await event.request.formData();
      const input = crmPartyInputFromForm(form);
      const values = failedValues(form);
      const result = await registry.invoke<CrmOperationResult<unknown>>(
        'crm.party.find-candidates',
        { kind: input.kind, contactPoints: input.contactPoints, limit: 10 },
        adminContext(event)
      );
      return actionResult(
        result,
        'Exact contact matches checked.',
        values,
        'candidates',
        true
      );
    },
    createInteraction: async (
      event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'request'>
    ) => {
      const form = await event.request.formData();
      const result = await registry.invoke<CrmOperationResult<unknown>>(
        'crm.interaction.create',
        {
          partyId: String(form.get('partyId') ?? ''),
          input: crmInteractionInputFromForm(form),
          requestId: String(form.get('interactionRequestId') ?? '')
        },
        adminContext(event)
      );
      if (result.ok) {
        redirect(
          303,
          `/admin/crm?partyId=${encodeURIComponent(String(form.get('partyId') ?? ''))}`
        );
      }
      return fail(result.status, {
        success: false,
        message: safeFailureMessage(result.status, 'interaction'),
        noteValues: crmSubmittedNoteFromForm(form)
      });
    },
    replaceTags: async (
      event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'request'>
    ) => {
      const form = await event.request.formData();
      const partyId = String(form.get('partyId') ?? '');
      if (!associationRecoveryWasReviewed(form)) {
        const tagValues = crmSubmittedTagsFromForm(form);
        return fail(400, {
          success: false,
          message:
            'Confirm that you reviewed the recovered tag selection before saving.',
          tagValues: { ...tagValues, recoveryRequiresReview: true as const }
        });
      }
      const tagKeys = boundedFormValues(form, 'tagKey', 32).items;
      const result = await registry.invoke<CrmOperationResult<unknown>>(
        'crm.party.tags.replace',
        {
          partyId,
          lockVersion: Number(form.get('lockVersion')),
          tagKeys
        },
        adminContext(event)
      );
      if (result.ok)
        redirect(303, `/admin/crm?partyId=${encodeURIComponent(partyId)}`);
      const tagValues = crmSubmittedTagsFromForm(form);
      return fail(result.status, {
        success: false,
        message: safeFailureMessage(result.status, 'tags'),
        tagValues: {
          ...tagValues,
          ...(result.status === 400 || tagValues.recoveryTruncated
            ? { recoveryRequiresReview: true as const }
            : {})
        }
      });
    },
    replaceRelationships: async (
      event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'request'>
    ) => {
      const form = await event.request.formData();
      const partyId = String(form.get('partyId') ?? '');
      if (!associationRecoveryWasReviewed(form)) {
        const relationshipValues = crmSubmittedRelationshipsFromForm(form);
        return fail(400, {
          success: false,
          message:
            'Confirm that you reviewed the recovered relationships before saving.',
          relationshipValues: {
            ...relationshipValues,
            recoveryRequiresReview: true as const
          }
        });
      }
      const targets = boundedFormValues(
        form,
        'relationshipTargetPartyId',
        64
      ).items;
      const relationTypes = boundedFormValues(
        form,
        'relationshipType',
        64
      ).items;
      const relationships = Array.from(
        { length: Math.max(targets.length, relationTypes.length) },
        (_, index) => ({
          targetPartyId: targets[index] ?? '',
          relationType: relationTypes[index] ?? ''
        })
      );
      const result = await registry.invoke<CrmOperationResult<unknown>>(
        'crm.party.relationships.replace',
        {
          partyId,
          lockVersion: Number(form.get('lockVersion')),
          relationships
        },
        adminContext(event)
      );
      if (result.ok)
        redirect(303, `/admin/crm?partyId=${encodeURIComponent(partyId)}`);
      const relationshipValues = crmSubmittedRelationshipsFromForm(form);
      return fail(result.status, {
        success: false,
        message: safeFailureMessage(result.status, 'relationships'),
        relationshipValues: {
          ...relationshipValues,
          ...(result.status === 400 || relationshipValues.recoveryTruncated
            ? { recoveryRequiresReview: true as const }
            : {})
        }
      });
    },
    prepareMerge: async (
      event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'request'>
    ) => {
      const form = await event.request.formData();
      const values = mergeChoicesFromForm(form);
      const selectedPartyId = values.selectedPartyId;
      const candidatePartyId = values.candidatePartyId;
      const survivorPartyId =
        values.survivorChoice === 'candidate'
          ? candidatePartyId
          : selectedPartyId;
      const loserPartyId =
        values.survivorChoice === 'candidate'
          ? selectedPartyId
          : candidatePartyId;
      const result = await registry.invoke<CrmOperationResult<CrmMergePreview>>(
        'crm.party.merge.prepare',
        {
          survivorPartyId,
          loserPartyId,
          requestId: values.prepareRequestId ?? ''
        },
        adminContext(event)
      );
      if (!result.ok || !result.data) {
        // A duplicate prepare command intentionally cannot replay a raw
        // review secret. Drop its consumed/unknown key so the fresh loader
        // render starts an explicitly new review attempt rather than looping.
        const retryValues =
          result.status === 409
            ? (() => {
                const {
                  prepareRequestId: _prepareRequestId,
                  ...withoutPrepareRequestId
                } = values;
                return withoutPrepareRequestId;
              })()
            : values;
        return fail(result.status, {
          success: false,
          message: safeFailureMessage(result.status, 'merge-prepare'),
          mergeValues: retryValues
        });
      }
      const review = result.data;
      // Keep this narrow: the raw secret is usable only in the rendered apply
      // form. The full internal plan never crosses
      // the route boundary.
      return {
        success: true,
        message: 'Review the irreversible merge below before applying it.',
        mergeReview: {
          survivorPartyId: review.survivor?.partyId,
          loserPartyId: review.loser?.partyId,
          survivorExpectedVersion: review.survivor?.expectedVersion,
          loserExpectedVersion: review.loser?.expectedVersion,
          planHash: review.planHash,
          reviewToken: review.reviewToken,
          requestId: mergeRequestId(),
          expiresAt: review.expiresAt,
          counts: review.plan?.counts
        }
      };
    },
    applyMerge: async (
      event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'request'>
    ) => {
      const form = await event.request.formData();
      const values = mergeChoicesFromForm(form);
      if (form.get('mergeAcknowledged') !== 'true') {
        return fail(400, {
          success: false,
          message:
            'Confirm that this irreversible merge cannot be undone before applying it.',
          mergeValues: values
        });
      }
      const result = await registry.invoke<
        CrmOperationResult<{ survivorPartyId?: string }>
      >(
        'crm.party.merge.apply',
        {
          survivorPartyId: form.get('survivorPartyId'),
          loserPartyId: form.get('loserPartyId'),
          survivorExpectedVersion: Number(form.get('survivorExpectedVersion')),
          loserExpectedVersion: Number(form.get('loserExpectedVersion')),
          planHash: form.get('planHash'),
          reviewToken: form.get('reviewToken'),
          requestId: form.get('requestId')
        },
        adminContext(event)
      );
      if (result.ok && result.data?.survivorPartyId) {
        redirect(
          303,
          `/admin/crm?partyId=${encodeURIComponent(result.data.survivorPartyId)}`
        );
      }
      return fail(result.status, {
        success: false,
        message: safeFailureMessage(result.status, 'merge-apply'),
        mergeValues: values
      });
    }
  };
}
