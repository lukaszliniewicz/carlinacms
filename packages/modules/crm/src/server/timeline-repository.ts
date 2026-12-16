import { and, desc, eq, lt, or } from 'drizzle-orm';
import { isDuplicateKeyError } from '@carlinacms/sveltekit/server/db/errors';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import { crmInteractions, crmParties } from './db-schema';
import type {
  CrmAdminInteraction,
  CrmAdminInteractionCreateRepositoryRequest,
  CrmAdminInteractionCreateRepositoryResult,
  CrmAdminInteractionListPage,
  CrmAdminInteractionListRepositoryRequest,
  CrmAdminInteractionRepository
} from './admin-contracts';
import type { CrmDatabase } from './database';

type CrmTransaction = Parameters<Parameters<CrmDatabase['transaction']>[0]>[0];

function interactionKind(value: string): CrmAdminInteraction['kind'] {
  if (
    value === 'email' ||
    value === 'phone' ||
    value === 'meeting' ||
    value === 'system'
  ) {
    return value;
  }
  return 'note';
}

function interactionSensitivity(
  value: string
): CrmAdminInteraction['sensitivity'] {
  return value === 'restricted' ? 'restricted' : 'personal';
}

function boundedAuditId(value: string): string {
  if (
    typeof value !== 'string' ||
    value.length < 1 ||
    value.length > 36 ||
    value.trim() !== value ||
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    /[\u0000-\u001f\u007f]/u.test(value)
  )
    throw new Error('CRM interaction audit id is invalid.');
  return value;
}

function toInteraction(
  row: typeof crmInteractions.$inferSelect
): CrmAdminInteraction {
  return {
    id: row.id,
    kind: interactionKind(row.kind),
    occurredAt: row.occurredAt.toISOString(),
    title: row.title,
    body: row.body,
    locale: row.locale ?? null,
    sensitivity: interactionSensitivity(row.sensitivity),
    actorId: row.actorId ?? null
  };
}

async function insertInteractionAudit(
  tx: CrmTransaction,
  request: CrmAdminInteractionCreateRepositoryRequest,
  interactionId: string
): Promise<void> {
  await tx.insert(auditEvents).values({
    id: boundedAuditId(request.idFactory.next()),
    actorId: request.actorId,
    action: 'crm.interaction.create',
    entityType: 'crm_interaction',
    entityId: interactionId,
    // Deliberately PII-free: no note text, party lookup material, or hidden
    // request token crosses the audit boundary.
    payload: {
      kind: 'note',
      sensitivity: 'personal',
      surface: request.surface ?? 'admin',
      ...(request.credentialId ? { credentialId: request.credentialId } : {}),
      ...(request.operatorAttested ? { operatorAttested: true } : {}),
      correlationId: request.auditCorrelationId
    },
    ipAddress: request.ipAddress,
    createdAt: request.occurredAt
  });
}

export function createCrmInteractionRepository(
  database: CrmDatabase
): CrmAdminInteractionRepository {
  async function listInteractions(
    request: CrmAdminInteractionListRepositoryRequest
  ): Promise<CrmAdminInteractionListPage | null> {
    return database.transaction(
      async (tx): Promise<CrmAdminInteractionListPage | null> => {
        // Hold the party-state lock through the PII query. This preserves the
        // metadata-first privacy boundary while closing the gap in which a
        // concurrent restriction could commit before title/body hydration.
        const parties = await tx
          .select({ id: crmParties.id, state: crmParties.state })
          .from(crmParties)
          .where(eq(crmParties.id, request.partyId))
          .limit(1)
          .for('update');
        if (parties[0]?.state !== 'active') return null;

        const cursorCondition = request.cursor
          ? or(
              lt(crmInteractions.occurredAt, request.cursor.occurredAt),
              and(
                eq(crmInteractions.occurredAt, request.cursor.occurredAt),
                lt(crmInteractions.id, request.cursor.id)
              )
            )
          : undefined;
        const rows = await tx
          .select()
          .from(crmInteractions)
          .where(
            and(
              eq(crmInteractions.partyId, request.partyId),
              eq(crmInteractions.sensitivity, 'personal'),
              cursorCondition
            )
          )
          .orderBy(desc(crmInteractions.occurredAt), desc(crmInteractions.id))
          .limit(request.limit + 1);
        const items = rows.slice(0, request.limit).map(toInteraction);
        const last = items.at(-1);
        return {
          items,
          ...(rows.length > request.limit && last
            ? { nextCursor: JSON.stringify([last.occurredAt, last.id]) }
            : {})
        };
      }
    );
  }

  async function createOnce(
    request: CrmAdminInteractionCreateRepositoryRequest
  ): Promise<
    | CrmAdminInteractionCreateRepositoryResult
    | { readonly outcome: 'conflict' }
    | null
  > {
    return database.transaction(
      async (
        tx
      ): Promise<
        | CrmAdminInteractionCreateRepositoryResult
        | { readonly outcome: 'conflict' }
        | null
      > => {
        // This metadata-only read is intentionally first. Interaction PII is not
        // selected for missing, restricted, or anonymized parties.
        const parties = await tx
          .select({ id: crmParties.id, state: crmParties.state })
          .from(crmParties)
          .where(eq(crmParties.id, request.partyId))
          .limit(1)
          .for('update');
        if (parties[0]?.state !== 'active') return null;

        const existingRows = await tx
          .select()
          .from(crmInteractions)
          .where(eq(crmInteractions.requestId, request.requestId))
          .limit(1)
          .for('update');
        const existing = existingRows[0];
        if (existing) {
          const unchanged =
            existing.partyId === request.partyId &&
            existing.kind === 'note' &&
            existing.title === request.title &&
            existing.body === request.body &&
            existing.actorId === request.actorId &&
            existing.locale === null &&
            existing.sensitivity === 'personal';
          return unchanged
            ? { outcome: 'unchanged', interaction: toInteraction(existing) }
            : { outcome: 'conflict' };
        }

        const interactionId = boundedAuditId(request.idFactory.next());
        await tx.insert(crmInteractions).values({
          id: interactionId,
          partyId: request.partyId,
          kind: 'note',
          occurredAt: request.occurredAt,
          title: request.title,
          body: request.body,
          locale: null,
          sensitivity: 'personal',
          actorId: request.actorId,
          correlationId: request.auditCorrelationId,
          requestId: request.requestId,
          lockVersion: 1,
          createdAt: request.occurredAt,
          updatedAt: request.occurredAt
        });
        await insertInteractionAudit(tx, request, interactionId);
        const insertedRows = await tx
          .select()
          .from(crmInteractions)
          .where(eq(crmInteractions.id, interactionId))
          .limit(1);
        const inserted = insertedRows[0];
        if (!inserted)
          throw new Error('CRM interaction insert did not return a row.');
        return { outcome: 'created', interaction: toInteraction(inserted) };
      }
    );
  }

  async function createInteraction(
    request: CrmAdminInteractionCreateRepositoryRequest
  ): Promise<
    | CrmAdminInteractionCreateRepositoryResult
    | { readonly outcome: 'conflict' }
    | null
  > {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await createOnce(request);
      } catch (error) {
        if (!isDuplicateKeyError(error) || attempt === 2) throw error;
      }
    }
    throw new Error('CRM interaction retry exhausted.');
  }

  return { listInteractions, createInteraction };
}
