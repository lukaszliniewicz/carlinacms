import { describe, expect, it } from 'vitest';
import { getTableColumns } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/mysql-core';
import type {
  TranslationReviewPolicy,
  TranslationStatus
} from '@carlinacms/core/content-types';
import { peopleCmsModule } from '@carlinacms/module-people/definition';
import {
  teamMemberGroups,
  teamMemberPublications,
  teamMembers
} from '@carlinacms/module-people/server/db-schema';
import {
  evaluateTeamTranslationReview,
  teamTranslationSourceHash,
  type TeamTranslationReviewSummary
} from '@carlinacms/module-people/server/translation';
import {
  peopleSchemaFixture,
  type FixtureTable
} from '../support/people-schema-fixture';

// Characterisation coverage for the People module before plan item P1.5 moves
// its storage. These pin behaviour that the current code already has; they do
// not describe a desired state.

describe('People translation source hash', () => {
  const source = {
    name: 'Source name',
    summary: 'First paragraph\n\nSecond   paragraph',
    biographyHtml: '<p>Source biography</p>',
    portraitAlt: 'Portrait of the source person'
  };
  // Pinned sha256 for the fixed snapshot above. A change of key order or of the
  // normalisation pipeline must change this literal.
  const sourceHash =
    'a8d2b87335c6183898dc79b598f0dd35ab66c4594480b5d0753fe13141db049f';

  it('produces a literal sha256 of the fixed snapshot', () => {
    expect(teamTranslationSourceHash(source)).toBe(sourceHash);
    expect(
      teamTranslationSourceHash({
        name: 'Café',
        summary: source.summary,
        biographyHtml: source.biographyHtml,
        portraitAlt: source.portraitAlt
      })
    ).toBe('a8b6f78aa4213137b571a4c6353f13f2819be3108486771b08838aa59acf249d');
  });

  it('collapses every \\s match after JSON encoding and NFC normalisation', () => {
    // The hash normalises to NFC, JSON-encodes the snapshot, then replaces each
    // \s run with one space and trims. JSON.stringify already escapes \n and
    // \t as backslash sequences, so those survive as text. NBSP (U+00A0),
    // U+2028 and other Unicode whitespace match \s and do collapse, which makes
    // visually identical names hash identically.
    expect(
      teamTranslationSourceHash({ ...source, name: 'Source\u00a0name' })
    ).toBe(sourceHash);
    expect(
      teamTranslationSourceHash({ ...source, name: 'Source\u2028name' })
    ).toBe(sourceHash);
    expect(teamTranslationSourceHash({ ...source, name: 'Source  name' })).toBe(
      sourceHash
    );
    expect(
      teamTranslationSourceHash({
        ...source,
        summary: 'First paragraph\nSecond paragraph'
      })
    ).not.toBe(sourceHash);
    expect(
      teamTranslationSourceHash({
        ...source,
        portraitAlt: 'A different portrait description'
      })
    ).not.toBe(sourceHash);
  });

  it('normalises composed and decomposed forms to the same hash', () => {
    const composed = { ...source, name: 'Caf\u00e9' };
    const decomposed = { ...source, name: 'Cafe\u0301' };
    expect(composed.name.normalize('NFC')).toBe('Caf\u00e9');
    expect(teamTranslationSourceHash(decomposed)).toBe(
      teamTranslationSourceHash(composed)
    );
  });
});

describe('People translation review evaluation', () => {
  const currentGuidance = 'This team translation is current and reviewed.';
  const openGuidance =
    'Review is optional. This team translation can be published now.';
  const advisoryUnacknowledged =
    'Review is recommended. Confirm “publish anyway” to continue.';
  const advisoryAcknowledged =
    'Review suggestions were acknowledged for this publication.';
  const requiredGuidance =
    'Review is required. Mark this team translation reviewed before publishing.';

  const reviewCase = (
    policy: TranslationReviewPolicy,
    status: TranslationStatus,
    needsReview: boolean,
    acknowledged: boolean,
    canPublish: boolean,
    requiresAcknowledgement: boolean,
    guidance: string
  ) => ({
    policy,
    status,
    needsReview,
    acknowledged,
    expected: {
      policy,
      status,
      hasWarnings: needsReview || status !== 'current',
      requiresAcknowledgement,
      canPublish,
      guidance
    } satisfies TeamTranslationReviewSummary
  });

  const cases = [
    reviewCase('open', 'current', false, false, true, false, currentGuidance),
    reviewCase('open', 'current', false, true, true, false, currentGuidance),
    reviewCase('open', 'needs_review', true, false, true, false, openGuidance),
    reviewCase('open', 'needs_review', true, true, true, false, openGuidance),
    reviewCase('open', 'outdated', true, false, true, false, openGuidance),
    reviewCase('open', 'outdated', true, true, true, false, openGuidance),
    reviewCase(
      'advisory',
      'current',
      false,
      false,
      true,
      false,
      currentGuidance
    ),
    reviewCase(
      'advisory',
      'current',
      false,
      true,
      true,
      false,
      currentGuidance
    ),
    reviewCase(
      'advisory',
      'needs_review',
      true,
      false,
      false,
      true,
      advisoryUnacknowledged
    ),
    reviewCase(
      'advisory',
      'needs_review',
      true,
      true,
      true,
      false,
      advisoryAcknowledged
    ),
    reviewCase(
      'advisory',
      'outdated',
      true,
      false,
      false,
      true,
      advisoryUnacknowledged
    ),
    reviewCase(
      'advisory',
      'outdated',
      true,
      true,
      true,
      false,
      advisoryAcknowledged
    ),
    reviewCase(
      'required',
      'current',
      false,
      false,
      true,
      false,
      currentGuidance
    ),
    reviewCase(
      'required',
      'current',
      false,
      true,
      true,
      false,
      currentGuidance
    ),
    reviewCase(
      'required',
      'needs_review',
      true,
      false,
      false,
      false,
      requiredGuidance
    ),
    reviewCase(
      'required',
      'needs_review',
      true,
      true,
      false,
      false,
      requiredGuidance
    ),
    reviewCase(
      'required',
      'outdated',
      true,
      false,
      false,
      false,
      requiredGuidance
    ),
    reviewCase(
      'required',
      'outdated',
      true,
      true,
      false,
      false,
      requiredGuidance
    ),
    reviewCase(
      'advisory',
      'current',
      true,
      false,
      false,
      true,
      advisoryUnacknowledged
    ),
    reviewCase(
      'required',
      'current',
      true,
      true,
      false,
      false,
      requiredGuidance
    ),
    reviewCase('open', 'outdated', false, false, true, false, openGuidance)
  ];

  it.each(cases)(
    'evaluates $policy/$status/needsReview=$needsReview/acknowledged=$acknowledged',
    ({ policy, status, needsReview, acknowledged, expected }) => {
      expect(
        evaluateTeamTranslationReview(policy, status, needsReview, acknowledged)
      ).toEqual(expected);
    }
  );
});

describe('People schema description used by the MariaDB fixture', () => {
  const fixtureTables: Record<string, FixtureTable> = Object.fromEntries(
    peopleSchemaFixture.map((table) => [table.name, table])
  );
  const drizzleTables = {
    team_member_groups: teamMemberGroups,
    team_members: teamMembers,
    team_member_publications: teamMemberPublications
  };

  function columnDefault(column: {
    hasDefault: boolean;
    default: unknown;
  }): unknown {
    if (!column.hasDefault) return undefined;
    const value = column.default;
    if (value && typeof value === 'object') {
      // drizzle stores SQL defaults as a SQL template with text chunks.
      const chunks = (value as { queryChunks?: unknown[] }).queryChunks ?? [];
      return {
        sql: chunks
          .map((chunk) => {
            const text = (chunk as { value?: unknown }).value;
            return Array.isArray(text) ? text.join('') : '';
          })
          .join('')
      };
    }
    return value;
  }

  it('describes exactly the three module tables', () => {
    expect(peopleSchemaFixture.map((table) => table.name).sort()).toEqual(
      Object.keys(drizzleTables).sort()
    );
  });

  it.each(Object.keys(drizzleTables))(
    'matches drizzle column, index and foreign-key definitions for %s',
    (name) => {
      const description = fixtureTables[name];
      const table = drizzleTables[name as keyof typeof drizzleTables];
      expect(description).toBeDefined();
      expect(table).toBeDefined();
      const config = getTableConfig(table);

      expect(
        config.columns.map((column) => ({
          name: column.name,
          sqlType: column.getSQLType(),
          nullable: !column.notNull,
          default: columnDefault(column),
          primaryKey: column.primary === true
        }))
      ).toEqual(
        description.columns.map((column) => ({
          name: column.name,
          sqlType: column.sqlType,
          nullable: column.nullable === true,
          default: column.default,
          primaryKey: column.primaryKey === true
        }))
      );

      const byName = <T extends { name: string }>(left: T, right: T) =>
        left.name.localeCompare(right.name);
      expect(
        config.indexes
          .map((index) => ({
            name: index.config.name,
            unique: index.config.unique === true,
            columns: index.config.columns.map(
              (column) => (column as { name?: string }).name ?? 'expression'
            )
          }))
          .sort(byName)
      ).toEqual(
        description.indexes
          .map((index) => ({
            name: index.name,
            unique: index.unique === true,
            columns: index.columns
          }))
          .sort(byName)
      );

      const describedForeignKeys = (description.foreignKeys ?? []).map(
        (foreignKey) => ({
          columns: foreignKey.columns,
          references: foreignKey.references,
          onDelete: foreignKey.onDelete
        })
      );
      const drizzleForeignKeys = config.foreignKeys.map((foreignKey) => {
        const reference = foreignKey.reference();
        return {
          columns: reference.columns.map((column) => column.name),
          references: {
            table: (
              reference.foreignTable as unknown as Record<symbol, string>
            )[Symbol.for('drizzle:Name')],
            columns: reference.foreignColumns.map((column) => column.name)
          },
          onDelete: foreignKey.onDelete
        };
      });
      expect(drizzleForeignKeys).toEqual(describedForeignKeys);
    }
  );

  it('declares the cascading publication foreign key the delete path relies on', () => {
    const publications = fixtureTables.team_member_publications;
    expect(publications.foreignKeys).toContainEqual({
      name: 'team_member_publications_member_fk',
      columns: ['member_id'],
      references: { table: 'team_members', columns: ['id'] },
      onDelete: 'cascade'
    });
  });
});

describe('People operation and schema surface', () => {
  it('has no unpublish operation and no slug column', () => {
    const operationIds = peopleCmsModule.operations.map(
      (operation) => operation.id
    );
    expect(operationIds).toEqual([
      'people.list',
      'people.read',
      'people.create',
      'people.translate',
      'people.update',
      'people.publish',
      'people.remove',
      'people.reorder'
    ]);
    expect(operationIds.filter((id) => id.includes('unpublish'))).toEqual([]);

    const restPaths = peopleCmsModule.operations.flatMap((operation) => {
      const rest = operation.adapters?.rest as { path?: string } | undefined;
      return rest?.path ? [rest.path] : [];
    });
    expect(restPaths.some((path) => path.includes('unpublish'))).toBe(false);

    for (const table of [
      teamMembers,
      teamMemberPublications,
      teamMemberGroups
    ]) {
      expect(Object.keys(getTableColumns(table))).not.toContain('slug');
    }
  });
});
