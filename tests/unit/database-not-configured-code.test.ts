import { describe, expect, it, vi } from 'vitest';

// The database singleton reads DATABASE_URL when it is first imported, so a
// developer's environment could otherwise give these services a real one.
// Hoisted above the imports, as in server-message-producers.test.ts.
vi.mock('@carlinacms/sveltekit/server/db', () => ({ db: null }));

import { retryableFailure } from '@carlinacms/agent/mcp/tool-result';
import { getCoreSiteOverview } from '@carlinacms/sveltekit/server/site-configuration-service';
import { getMaintenanceStatus } from '@carlinacms/sveltekit/server/maintenance-service';
import { listArticles } from '@carlinacms/module-news/server/article-service';
import { listNewsAuthorProfiles } from '@carlinacms/module-news/server/authors';

const actor = {
  userId: 'admin',
  ipAddress: '127.0.0.1',
  surface: 'admin',
  isAdmin: true
} as never;

function codeOf(result: unknown): unknown {
  const value = result as {
    code?: unknown;
    details?: { code?: unknown };
  };
  return value.code ?? value.details?.code;
}

/**
 * Without a database every service answers 503 with one code, which tells an
 * agent that sending the call again cannot help until the installation is
 * configured.
 */
describe('a missing database', () => {
  it('is answered with database_not_configured by services that did not code it', async () => {
    const answers = [
      await getCoreSiteOverview(),
      await getMaintenanceStatus(),
      await listArticles(),
      await listNewsAuthorProfiles(undefined as never, actor)
    ];
    for (const answer of answers) {
      expect(answer).toMatchObject({ ok: false, status: 503 });
      expect(codeOf(answer)).toBe('database_not_configured');
    }
  });

  it('is not retryable', () => {
    expect(retryableFailure(503, 'database_not_configured')).toBe(false);
  });
});
