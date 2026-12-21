import type { RequestHandler } from './$types';
import { sql } from 'drizzle-orm';
import { db } from '@carlinacms/sveltekit/server/db';
import { validateRuntimeConfiguration } from '@carlinacms/sveltekit/server/runtime-config';
import { assertCmsAuthSigningReady } from '@carlinacms/sveltekit/server/auth-readiness';
import '#lib/site/application.ts';
import { applicationRuntime } from '#lib/site/server/application-runtime.ts';
import { createSiteReadinessResponse } from '#lib/site/server/health-readiness.ts';

export const GET: RequestHandler = async () => {
  return createSiteReadinessResponse({
    validateRuntimeConfiguration,
    probeDatabase: async () => {
      if (db) await db.execute(sql`select 1`);
    },
    assertAuthSigningReady: () => assertCmsAuthSigningReady(),
    applicationRuntime
  });
};
