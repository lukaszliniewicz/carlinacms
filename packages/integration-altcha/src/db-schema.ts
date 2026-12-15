import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  datetime,
  index,
  int,
  mysqlTable,
  uniqueIndex,
  varchar
} from 'drizzle-orm/mysql-core';

const exactToken = customType<{
  data: string;
  driverData: string;
  config: { length: number };
  configRequired: true;
}>({
  dataType: ({ length }) =>
    `varchar(${length}) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin`
});
const exactAsciiFixed = customType<{
  data: string;
  driverData: string;
  config: { length: number };
  configRequired: true;
}>({
  dataType: ({ length }) =>
    `char(${length}) CHARACTER SET ascii COLLATE ascii_bin`
});

export const altchaChallenges = mysqlTable(
  'altcha_challenges',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    protocolId: exactToken('protocol_id', { length: 120 }).notNull(),
    challengeKeyHash: exactAsciiFixed('challenge_key_hash', {
      length: 64
    }).notNull(),
    issuedAt: datetime('issued_at', { mode: 'date', fsp: 6 }).notNull(),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 6 }).notNull(),
    consumedAt: datetime('consumed_at', { mode: 'date', fsp: 6 }),
    lockVersion: int('lock_version', { unsigned: true }).notNull().default(1),
    createdAt: datetime('created_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 6 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(6)`)
  },
  (table) => [
    uniqueIndex('altcha_challenges_key_unique').on(table.challengeKeyHash),
    index('altcha_challenges_expiry_idx').on(table.expiresAt, table.id),
    index('altcha_challenges_protocol_issued_idx').on(
      table.protocolId,
      table.issuedAt,
      table.id
    ),
    check(
      'altcha_challenges_protocol_ck',
      sql`${table.protocolId} REGEXP '^[A-Za-z][A-Za-z0-9._:-]{0,119}$'`
    ),
    check(
      'altcha_challenges_key_hash_ck',
      sql`${table.challengeKeyHash} REGEXP '^[0-9a-f]{64}$'`
    ),
    check(
      'altcha_challenges_expiry_ck',
      sql`${table.expiresAt} > ${table.issuedAt}`
    ),
    check(
      'altcha_challenges_consumed_ck',
      sql`${table.consumedAt} IS NULL OR (${table.consumedAt} >= ${table.issuedAt} AND ${table.consumedAt} <= ${table.expiresAt})`
    ),
    check('altcha_challenges_lock_ck', sql`${table.lockVersion} >= 1`)
  ]
);
