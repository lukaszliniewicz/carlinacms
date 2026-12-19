import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
  failure,
  isTransientConflictCode,
  resultCode
} from '@carlinacms/agent/mcp/tool-result';

const root = join(import.meta.dirname, '..', '..');

// Conflicts that clear once the caller reads the target again.
const transient = [
  'page.changed_elsewhere',
  'page.source_changed_elsewhere',
  'page.source_changed',
  'page.pair_changed_elsewhere',
  'page.pair_relationship_changed',
  'page.schedule_changed_elsewhere',
  'redirects.changed_elsewhere',
  'locales.changed_elsewhere',
  'locales.messages_changed_elsewhere',
  'locales.configuration_changed',
  'menus.changed_elsewhere',
  'menus.menu_changed',
  'menus.item_changed',
  'media.changed_elsewhere',
  'users.changed_elsewhere',
  'users.credential_changed',
  'brand.changed_elsewhere',
  'theme.changed_elsewhere',
  'seo.changed_elsewhere',
  'site.configuration_changed_elsewhere',
  'maintenance.media_job_changed',
  'maintenance.schedule_changed',
  'record.changed_elsewhere',
  'record.source_changed',
  'record.group_changed',
  'record.list_changed',
  'documentation.changed_elsewhere',
  'crm.party_changed',
  'crm.record_changed',
  'booking.changed_elsewhere',
  'calendar.changed_elsewhere',
  'consent.changed_elsewhere',
  'payments.changed_elsewhere'
];

// Refusals that repeat however often the same call is sent.
const permanent = [
  'conflict',
  'idempotency_conflict',
  'redirects.source_live_page',
  'redirects.source_exists',
  'page.slug_taken',
  'page.slug_redirected',
  'page.slug_collection_route',
  'page.slug_unchanged',
  'page.home_slug_fixed',
  'page.translation_exists',
  'page.translation_created_concurrently',
  'page.not_scheduled',
  'page.delete_requires_unpublish',
  'locales.code_exists',
  'menus.menu_full',
  'media.in_use',
  'users.email_already_exists',
  'maintenance.media_job_not_failed',
  'maintenance.schedule_finished',
  'record.slug_taken',
  'record.translation_exists',
  'record.list_full',
  'record.has_translations',
  'record.not_published',
  'crm.note_request_conflict',
  'crm.record_conflict',
  'crm.record_not_editable'
];

describe('MCP retry hints', () => {
  it('marks a conflict retryable only when the target changed since it was read', () => {
    for (const code of transient) {
      expect(isTransientConflictCode(code), code).toBe(true);
      expect(failure(409, 'Changed.', undefined, code).error, code).toEqual(
        expect.objectContaining({ code, status: 409, retryable: true })
      );
    }
    for (const code of permanent) {
      expect(isTransientConflictCode(code), code).toBe(false);
      expect(failure(409, 'Refused.', undefined, code).error, code).toEqual(
        expect.objectContaining({ code, status: 409, retryable: false })
      );
    }
  });

  it('reads the code from the details when no code is passed', () => {
    expect(
      failure(409, 'Taken.', { code: 'page.slug_taken' }).error
    ).toMatchObject({ code: 'page.slug_taken', retryable: false });
    expect(
      failure(409, 'Changed.', {
        code: 'page.changed_elsewhere',
        currentLockVersion: 3
      }).error
    ).toMatchObject({ code: 'page.changed_elsewhere', retryable: true });
    expect(failure(409, 'Bare.').error).toMatchObject({
      code: 'conflict',
      retryable: false
    });
    expect(resultCode({ code: 'top', details: { code: 'nested' } })).toBe(
      'top'
    );
    expect(resultCode({ details: { code: 'nested' } })).toBe('nested');
    expect(resultCode({ message: 'No code.' })).toBeUndefined();
  });

  it('keeps busy and unavailable answers retryable, but not a disabled workflow', () => {
    expect(failure(429, 'Slow down.').error?.retryable).toBe(true);
    expect(
      failure(503, 'Busy.', undefined, 'idempotency_busy').error?.retryable
    ).toBe(true);
    expect(failure(500, 'Failed.').error?.retryable).toBe(true);
    expect(
      failure(503, 'Not enabled.', undefined, 'disabled').error?.retryable
    ).toBe(false);
    // Every service answers a missing database with a code ending so, whether
    // its own or the shared one, and no resend can clear it.
    for (const code of [
      'page.database_not_configured',
      'database_not_configured'
    ])
      expect(
        failure(503, 'No database.', undefined, code).error?.retryable,
        code
      ).toBe(false);
    for (const status of [400, 403, 404, 422])
      expect(failure(status, 'No.').error?.retryable, String(status)).toBe(
        false
      );
  });
});

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    if (entry === 'node_modules') return [];
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return path.endsWith('.ts') && !path.endsWith('.d.ts') ? [path] : [];
  });
}

/**
 * The tool envelope's `retryable` follows the code, so a tool that builds a
 * failure from a service result must pass the result's code on. Without
 * it a stale-version conflict turns into a bare `conflict` (a refusal) and
 * a refusal loses its name.
 */
describe('MCP tool sources across the registry', () => {
  it('pass the service code to every failure built from a result', () => {
    const offenders: string[] = [];
    let checked = 0;
    for (const file of sourceFiles(join(root, 'packages'))) {
      const text = readFileSync(file, 'utf8');
      if (
        !/\bfailure\b/u.test(text) ||
        !/(?:mcp\/|\.\/)(?:tool-result|runtime)'/u.test(text)
      )
        continue;
      const source = ts.createSourceFile(
        file,
        text,
        ts.ScriptTarget.Latest,
        true
      );
      const visit = (node: ts.Node) => {
        if (
          ts.isCallExpression(node) &&
          ts.isIdentifier(node.expression) &&
          node.expression.text === 'failure'
        ) {
          const [status] = node.arguments;
          // A literal status is the tool's own refusal, not a service's.
          if (status && !ts.isNumericLiteral(status)) {
            checked += 1;
            if (node.arguments.length < 4) {
              const { line } = source.getLineAndCharacterOfPosition(
                node.getStart()
              );
              offenders.push(`${relative(root, file)}:${line + 1}`);
            }
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    expect(checked).toBeGreaterThan(50);
    expect(
      offenders,
      'failure() calls built from a result without its code'
    ).toEqual([]);
  });
});
