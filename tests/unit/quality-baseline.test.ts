import { describe, expect, it } from 'vitest';
import {
  compareBaseline,
  createBaseline,
  fingerprintFinding
} from '../../quality/baseline.mjs';

const metadata = {
  tool: 'eslint',
  version: '9.2.0',
  owner: 'platform-quality',
  reason: 'Recorded before the selected rule is enforced.',
  createdAt: '2026-09-01',
  reviewBy: '2026-12-01',
  removalCondition: 'Remove after the remaining violations are fixed.'
};

type FindingInput = {
  tool: string;
  path: string;
  rule: string;
  message: string;
  line?: number;
  column?: number;
};

function finding(overrides: Partial<FindingInput> = {}) {
  return {
    tool: 'eslint',
    path: 'packages/example/src/file.ts',
    rule: 'no-legacy-call',
    message: 'Legacy call is present.',
    line: 10,
    column: 4,
    ...overrides
  };
}

function fingerprinted(
  context = 'const value = legacyCall();',
  overrides: Partial<FindingInput> = {}
) {
  const item = finding(overrides);
  return { ...item, fingerprint: fingerprintFinding(item, context) };
}

function baselineFor(items: ReturnType<typeof fingerprinted>[]) {
  return createBaseline(items, metadata);
}

describe('quality finding baselines', () => {
  it('passes when there is no baseline and no finding', () => {
    expect(
      compareBaseline([], null, {
        tool: metadata.tool,
        version: metadata.version,
        today: '2026-09-23'
      })
    ).toEqual({
      ok: true,
      accepted: [],
      newFindings: [],
      staleEntries: [],
      errors: []
    });
  });

  it('keeps an empty baseline valid after its review date', () => {
    const baseline = { ...baselineFor([]), reviewBy: '2026-09-22' };
    const options = {
      tool: metadata.tool,
      version: metadata.version,
      today: '2027-06-01'
    };

    expect(compareBaseline([], baseline, options)).toEqual({
      ok: true,
      accepted: [],
      newFindings: [],
      staleEntries: [],
      errors: []
    });

    const current = fingerprinted();
    const withFinding = compareBaseline([current], baseline, options);
    expect(withFinding.ok).toBe(false);
    expect(withFinding.newFindings).toEqual([current]);
    expect(withFinding.errors).toEqual([]);
  });

  it('treats every finding as new when no baseline exists', () => {
    const current = fingerprinted();
    const result = compareBaseline([current], null, {
      tool: metadata.tool,
      version: metadata.version,
      today: '2026-09-23'
    });

    expect(result.ok).toBe(false);
    expect(result.accepted).toEqual([]);
    expect(result.newFindings).toEqual([current]);
    expect(result.staleEntries).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it('accepts an exact replay and preserves the declared metadata', () => {
    const current = fingerprinted();
    const baseline = baselineFor([current]);

    expect(baseline).toMatchObject({
      schemaVersion: 1,
      ...metadata,
      entries: [
        {
          fingerprint: current.fingerprint,
          path: current.path,
          rule: current.rule,
          message: current.message,
          count: 1
        }
      ]
    });
    expect(
      compareBaseline([current], baseline, {
        tool: metadata.tool,
        version: metadata.version,
        today: '2026-09-23'
      })
    ).toMatchObject({
      ok: true,
      accepted: [current],
      newFindings: [],
      staleEntries: [],
      errors: []
    });
  });

  it('groups counts and sorts entries deterministically', () => {
    const first = fingerprinted('const a = legacyCall();', {
      path: 'src/a.ts'
    });
    const second = fingerprinted('const b = legacyCall();', {
      path: 'src/b.ts'
    });
    const baseline = baselineFor([second, first, first]);

    expect(baseline.entries).toEqual(
      [
        {
          fingerprint: first.fingerprint,
          path: first.path,
          rule: first.rule,
          message: first.message,
          count: 2
        },
        {
          fingerprint: second.fingerprint,
          path: second.path,
          rule: second.rule,
          message: second.message,
          count: 1
        }
      ].sort((left, right) => left.fingerprint.localeCompare(right.fingerprint))
    );
  });

  it('reports occurrences beyond the exact baseline count as new', () => {
    const current = fingerprinted();
    const baseline = baselineFor([current]);
    const result = compareBaseline([current, current], baseline, {
      tool: metadata.tool,
      version: metadata.version,
      today: '2026-09-23'
    });

    expect(result.ok).toBe(false);
    expect(result.accepted).toHaveLength(1);
    expect(result.newFindings).toEqual([current]);
    expect(result.staleEntries).toEqual([]);
  });

  it('requires the same context, rule, and diagnostic identity', () => {
    const existing = fingerprinted('const value = legacyCall();');
    const baseline = baselineFor([existing]);
    const changedContext = fingerprinted('const value = differentCall();');
    const changedRule = fingerprinted('const value = legacyCall();', {
      rule: 'other-rule'
    });
    const result = compareBaseline([changedContext, changedRule], baseline, {
      tool: metadata.tool,
      version: metadata.version,
      today: '2026-09-23'
    });

    expect(result.ok).toBe(false);
    expect(result.accepted).toEqual([]);
    expect(result.newFindings).toEqual([changedContext, changedRule]);
    expect(result.staleEntries).toEqual([baseline.entries[0]]);
  });

  it('does not fingerprint line or column movement', () => {
    const original = fingerprinted('  const value = legacyCall();  ', {
      line: 10,
      column: 4
    });
    const moved = fingerprinted('\tconst value = legacyCall();\t', {
      line: 201,
      column: 19
    });
    const baseline = baselineFor([original]);

    expect(moved.fingerprint).toBe(original.fingerprint);
    expect(
      compareBaseline([moved], baseline, {
        tool: metadata.tool,
        version: metadata.version,
        today: '2026-09-23'
      }).ok
    ).toBe(true);
  });

  it('normalizes CRLF and trims each context line before hashing', () => {
    const item = finding();

    expect(fingerprintFinding(item, '  first  \r\n second\t')).toBe(
      fingerprintFinding(item, 'first\nsecond')
    );
  });

  it('fails closed for malformed baselines and unsafe paths', () => {
    const current = fingerprinted();
    for (const path of ['../outside.ts', '/absolute.ts', 'src\\outside.ts']) {
      expect(() => fingerprintFinding(finding({ path }))).toThrow(
        /safe relative POSIX path/
      );
    }

    const malformed = { ...baselineFor([current]) };
    delete (malformed as Partial<typeof malformed>).owner;
    const result = compareBaseline([current], malformed, {
      tool: metadata.tool,
      version: metadata.version,
      today: '2026-09-23'
    });

    expect(result.ok).toBe(false);
    expect(result.accepted).toEqual([]);
    expect(result.newFindings).toEqual([current]);
    expect(result.errors).toContain('baseline is missing field: owner');

    const unsafeBaseline = baselineFor([current]);
    unsafeBaseline.entries[0].path = '../outside.ts';
    expect(
      compareBaseline([current], unsafeBaseline, {
        tool: metadata.tool,
        version: metadata.version,
        today: '2026-09-23'
      }).errors
    ).toContain('baseline.entries[0].path must be a safe relative POSIX path');
  });

  it.each([
    [
      'wrong tool',
      { tool: 'knip' },
      'baseline tool knip does not match current tool eslint'
    ],
    [
      'wrong version',
      { version: '9.3.0' },
      'baseline version 9.3.0 does not match current version 9.2.0'
    ],
    [
      'expired review date',
      { reviewBy: '2026-09-22' },
      'baseline review date 2026-09-22 has expired'
    ],
    [
      'future creation date',
      { createdAt: '2026-10-01' },
      'baseline is not active until 2026-10-01'
    ]
  ])('rejects a baseline with %s', (_label, override, expectedError) => {
    const current = fingerprinted();
    const baseline = { ...baselineFor([current]), ...override };
    const result = compareBaseline([current], baseline, {
      tool: metadata.tool,
      version: metadata.version,
      today: '2026-09-23'
    });

    expect(result.ok).toBe(false);
    expect(result.accepted).toEqual([]);
    expect(result.newFindings).toEqual([current]);
    expect(result.errors).toContain(expectedError);
  });

  it('rejects noncanonical, reversed, or invalid review dates when creating a baseline', () => {
    const current = fingerprinted();

    expect(() =>
      createBaseline([current], { ...metadata, createdAt: '2026-9-01' })
    ).toThrow(/canonical YYYY-MM-DD/);
    expect(() =>
      createBaseline([current], { ...metadata, createdAt: '2026-12-02' })
    ).toThrow(/on or before/);
    expect(() =>
      createBaseline([current], { ...metadata, reviewBy: '2026-02-30' })
    ).toThrow(/canonical YYYY-MM-DD/);
    expect(() =>
      createBaseline([current], { ...metadata, removalCondition: '   ' })
    ).toThrow(/removalCondition/);
  });

  it('reports unused counts and entries as stale', () => {
    const retained = fingerprinted('const a = legacyCall();', {
      path: 'src/a.ts'
    });
    const removed = fingerprinted('const b = legacyCall();', {
      path: 'src/b.ts'
    });
    const baseline = baselineFor([retained, retained, removed]);
    const result = compareBaseline([retained], baseline, {
      tool: metadata.tool,
      version: metadata.version,
      today: '2026-09-23'
    });

    expect(result.ok).toBe(false);
    expect(result.accepted).toEqual([retained]);
    expect(result.newFindings).toEqual([]);
    expect(result.staleEntries).toEqual(
      [
        {
          ...baseline.entries.find(
            (entry) => entry.fingerprint === retained.fingerprint
          )!,
          count: 1
        },
        baseline.entries.find(
          (entry) => entry.fingerprint === removed.fingerprint
        )!
      ].sort((left, right) => left.fingerprint.localeCompare(right.fingerprint))
    );
  });

  it('does not mutate findings, baselines, or options', () => {
    const current = fingerprinted();
    const baseline = baselineFor([current]);
    const options = {
      tool: metadata.tool,
      version: metadata.version,
      today: '2026-09-23'
    };
    const before = structuredClone({ current, baseline, options, metadata });

    createBaseline([current], metadata);
    compareBaseline([current], baseline, options);

    expect({ current, baseline, options, metadata }).toEqual(before);
  });

  it('rejects mixed-tool and inconsistent-fingerprint inputs when creating a baseline', () => {
    const current = fingerprinted();

    expect(() =>
      createBaseline([current, fingerprinted('', { tool: 'knip' })], metadata)
    ).toThrow(/does not match options.tool/);
    expect(() =>
      createBaseline([current, { ...current, path: 'src/other.ts' }], metadata)
    ).toThrow(/inconsistent finding identity/);
  });
});
