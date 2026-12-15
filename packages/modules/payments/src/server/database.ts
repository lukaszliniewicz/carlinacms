import type { MySql2Database } from 'drizzle-orm/mysql2';
import * as coreSchema from '@carlinacms/sveltekit/server/db/schema/core';
import * as paymentsSchema from './db-schema';
export type PaymentsSchema = typeof coreSchema & typeof paymentsSchema;
export type PaymentsDatabase = MySql2Database<PaymentsSchema>;
