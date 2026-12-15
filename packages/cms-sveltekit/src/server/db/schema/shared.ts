import { datetime } from 'drizzle-orm/mysql-core';
import { sql } from 'drizzle-orm';

export const timestamps = {
  createdAt: datetime('created_at', { mode: 'date' })
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`),
  updatedAt: datetime('updated_at', { mode: 'date' })
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`)
};
