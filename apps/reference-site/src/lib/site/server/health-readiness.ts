import { json } from '@sveltejs/kit';
import type { ApplicationRuntime } from '@carlinacms/core/application-runtime';

const headers = {
  'cache-control': 'no-store'
};

export interface SiteReadinessChecks {
  readonly validateRuntimeConfiguration: () => void | Promise<void>;
  readonly probeDatabase: () => Promise<void>;
  readonly assertAuthSigningReady: () => Promise<unknown>;
  readonly applicationRuntime: Pick<ApplicationRuntime, 'health'>;
}

/**
 * Keep readiness intentionally terse. Runtime contributions may contain
 * deployment or private configuration diagnostics and must never be exposed
 * by the public endpoint.
 */
export async function createSiteReadinessResponse(
  checks: SiteReadinessChecks
): Promise<Response> {
  try {
    await checks.validateRuntimeConfiguration();
    await checks.probeDatabase();
    await checks.assertAuthSigningReady();
    const contributions = await checks.applicationRuntime.health();
    if (contributions.some((contribution) => contribution.status === 'error')) {
      throw new Error(
        'A required application runtime contribution is unavailable.'
      );
    }
    return json({ status: 'ok' }, { headers });
  } catch {
    return json({ status: 'unavailable' }, { status: 503, headers });
  }
}
