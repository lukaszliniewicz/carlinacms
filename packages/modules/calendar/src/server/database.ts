import type { MySql2Database } from 'drizzle-orm/mysql2';

import * as coreSchema from '@carlinacms/sveltekit/server/db/schema/core';
import * as calendarSchema from './db-schema';

export type CalendarSchema = typeof coreSchema & typeof calendarSchema;
export type CalendarDatabase = MySql2Database<CalendarSchema>;
