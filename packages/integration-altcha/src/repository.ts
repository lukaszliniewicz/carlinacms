import { and, asc, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import { altchaChallenges } from './db-schema';

const MAX_MAINTENANCE_LIMIT = 500;

type AltchaTransaction = {
  select(...args: never[]): any;
  insert(...args: never[]): any;
  update(...args: never[]): any;
  delete(table: any): any;
};

export interface AltchaDatabase extends AltchaTransaction {
  transaction<T>(
    callback: (transaction: AltchaTransaction) => Promise<T>
  ): Promise<T>;
}

export interface AltchaChallengeRecordInput {
  readonly id: string;
  readonly protocolId: string;
  readonly challengeKeyHash: string;
  readonly issuedAt: Date;
  readonly expiresAt: Date;
}

export interface AltchaChallengeConsumeInput {
  readonly protocolId: string;
  readonly challengeKeyHash: string;
  readonly at: Date;
}

export type AltchaChallengeConsumeOutcome =
  'consumed' | 'expired' | 'missing' | 'replayed';

export interface AltchaChallengeRepository {
  readonly issue: (input: AltchaChallengeRecordInput) => Promise<void>;
  readonly consume: (
    input: AltchaChallengeConsumeInput
  ) => Promise<AltchaChallengeConsumeOutcome>;
  readonly purgeExpired: (input?: {
    readonly at?: Date;
    readonly limit?: number;
  }) => Promise<number>;
}

function trustedDate(value: Date, field: string): Date {
  if (!(value instanceof Date) || Number.isNaN(value.getTime()))
    throw new TypeError(`${field} must be a valid Date.`);
  return new Date(value.getTime());
}

function limit(value: number | undefined): number {
  const result = value ?? 100;
  if (
    !Number.isSafeInteger(result) ||
    result < 1 ||
    result > MAX_MAINTENANCE_LIMIT
  ) {
    throw new TypeError(
      `limit must be an integer between 1 and ${MAX_MAINTENANCE_LIMIT}.`
    );
  }
  return result;
}

export function createAltchaChallengeRepository(
  database: AltchaDatabase
): AltchaChallengeRepository {
  if (!database || typeof database.transaction !== 'function')
    throw new TypeError('A transactional database is required.');
  return Object.freeze({
    async issue(input: AltchaChallengeRecordInput): Promise<void> {
      const issuedAt = trustedDate(input.issuedAt, 'issuedAt');
      const expiresAt = trustedDate(input.expiresAt, 'expiresAt');
      if (expiresAt.getTime() <= issuedAt.getTime())
        throw new TypeError('expiresAt must follow issuedAt.');
      await (database as any)
        .insert(altchaChallenges)
        .values({ ...input, issuedAt, expiresAt });
    },

    async consume(
      input: AltchaChallengeConsumeInput
    ): Promise<AltchaChallengeConsumeOutcome> {
      const at = trustedDate(input.at, 'at');
      const updated = await (database as any)
        .update(altchaChallenges)
        .set({
          consumedAt: at,
          lockVersion: sql`${altchaChallenges.lockVersion} + 1`,
          updatedAt: at
        })
        .where(
          and(
            eq(altchaChallenges.protocolId, input.protocolId),
            eq(altchaChallenges.challengeKeyHash, input.challengeKeyHash),
            isNull(altchaChallenges.consumedAt),
            gte(altchaChallenges.expiresAt, at)
          )
        );
      if (affectedRowCount(updated) === 1) return 'consumed';
      const [row] = await (database as any)
        .select({
          consumedAt: altchaChallenges.consumedAt,
          expiresAt: altchaChallenges.expiresAt
        })
        .from(altchaChallenges)
        .where(
          and(
            eq(altchaChallenges.protocolId, input.protocolId),
            eq(altchaChallenges.challengeKeyHash, input.challengeKeyHash)
          )
        )
        .limit(1);
      if (!row) return 'missing';
      if (row.consumedAt) return 'replayed';
      return new Date(row.expiresAt).getTime() < at.getTime()
        ? 'expired'
        : 'replayed';
    },

    async purgeExpired(
      input: { readonly at?: Date; readonly limit?: number } = {}
    ): Promise<number> {
      const at = trustedDate(input.at ?? new Date(), 'at');
      const boundedLimit = limit(input.limit);
      return database.transaction(async (transaction) => {
        const rows = await (transaction as any)
          .select({ id: altchaChallenges.id })
          .from(altchaChallenges)
          .where(lte(altchaChallenges.expiresAt, at))
          .orderBy(asc(altchaChallenges.expiresAt), asc(altchaChallenges.id))
          .limit(boundedLimit)
          .for('update');
        let deleted = 0;
        for (const row of rows) {
          const result = await transaction
            .delete(altchaChallenges)
            .where(eq(altchaChallenges.id, row.id));
          if (affectedRowCount(result) !== 1)
            throw new Error('ALTCHA challenge cleanup lost a locked row.');
          deleted += 1;
        }
        return deleted;
      });
    }
  });
}
