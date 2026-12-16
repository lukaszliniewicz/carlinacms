import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { discoverSourceFiles } from '../../quality/inventory.mjs';

// The reviewed inventory in docs/static-debt-exceptions.json must name every
// directive that suppresses one of its rules, and nothing that is gone. No
// analyzer enforces that, so this compares the record with the source.

type Site = { path: string; expression: string };
type Inventory = {
  rules: {
    'no-control-regex': { expressions: Site[] };
    'svelte/no-at-html-tags': { sites: Site[] };
    'svelte/no-navigation-without-resolve': { sites: Site[] };
    'prefer-const': { paths: string[] };
    '@typescript-eslint/no-empty-object-type': { interfaces: string[] };
    'preserve-caught-error': { paths: string[] };
    'Knip duplicates': { paths: string[] };
  };
  creationTemplates: {
    directives: { path: string; line: number; directive: string }[];
  };
};

const TEMPLATE = 'packages/cms-cli/template/';
const DIRECTIVE =
  /eslint-disable(?:-next-line|-line)?[ \t]+(.+?)(?:[ \t]+--[ \t]|[ \t]*\*\/|[ \t]*-->|$)/gmu;

let inventory: Inventory;
const sources = new Map<string, string>();

beforeAll(async () => {
  inventory = JSON.parse(
    await readFile('docs/static-debt-exceptions.json', 'utf8')
  ) as Inventory;
  for (const file of await discoverSourceFiles(process.cwd(), [
    'apps',
    'packages',
    'quality',
    'scripts',
    'tests'
  ])) {
    sources.set(file, await readFile(file, 'utf8'));
  }
});

function tally(paths: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of paths) counts[item] = (counts[item] ?? 0) + 1;
  return counts;
}

/** Files outside the creation template, once per directive for `rule`. */
function directives(rule: string, inTemplate = false): string[] {
  const found: string[] = [];
  for (const [file, text] of sources) {
    if (file.startsWith(TEMPLATE) !== inTemplate) continue;
    for (const match of text.matchAll(DIRECTIVE)) {
      const rules = match[1]!.split(',').map((item) => item.trim());
      if (rules.includes(rule)) found.push(file);
    }
  }
  return found;
}

describe('static-debt exception inventory', () => {
  it.each([
    ['no-control-regex', () => inventory.rules['no-control-regex'].expressions],
    [
      'svelte/no-at-html-tags',
      () => inventory.rules['svelte/no-at-html-tags'].sites
    ],
    [
      'svelte/no-navigation-without-resolve',
      () => inventory.rules['svelte/no-navigation-without-resolve'].sites
    ]
  ])('records every %s directive, file by file', (rule, sites) => {
    const recorded = sites();
    expect(tally(directives(rule))).toEqual(
      tally(recorded.map((site) => site.path))
    );
    for (const site of recorded) {
      const text = sources.get(site.path)!.replace(/\s+/gu, ' ');
      expect(text, `${site.path}: ${site.expression}`).toContain(
        site.expression.replace(/\s+/gu, ' ')
      );
    }
  });

  it.each(['prefer-const', 'preserve-caught-error'] as const)(
    'names every file with a %s directive',
    (rule) => {
      expect(new Set(directives(rule))).toEqual(
        new Set(inventory.rules[rule].paths)
      );
    }
  );

  it('names every empty interface kept for declaration merging', () => {
    const rule = '@typescript-eslint/no-empty-object-type';
    const declared: string[] = [];
    for (const [file, text] of sources) {
      if (file.startsWith(TEMPLATE)) continue;
      const lines = text.split('\n');
      lines.forEach((line, index) => {
        if (!line.includes(`eslint-disable-next-line ${rule}`)) return;
        const name = /interface (\w+)/u.exec(lines[index + 1] ?? '')?.[1];
        declared.push(name ?? `${file}:${index + 2}`);
      });
    }
    expect(declared.sort()).toEqual(
      [...inventory.rules[rule].interfaces].sort()
    );
  });

  it('names every file that keeps an @alias for Knip', () => {
    const files = [...sources]
      .filter(
        ([file, text]) => !file.startsWith(TEMPLATE) && text.includes('@alias')
      )
      .map(([file]) => file)
      .filter((file) => file !== 'tests/unit/static-debt-inventory.test.ts');
    expect(new Set(files)).toEqual(
      new Set(inventory.rules['Knip duplicates'].paths)
    );
  });

  it('records each creation-template directive at its line', () => {
    const recorded = inventory.creationTemplates.directives;
    const rules = [
      'no-control-regex',
      'svelte/no-at-html-tags',
      'svelte/no-navigation-without-resolve'
    ];
    expect(tally(rules.flatMap((rule) => directives(rule, true)))).toEqual(
      tally(recorded.map((entry) => entry.path))
    );
    for (const entry of recorded) {
      const line = sources.get(entry.path)!.split('\n')[entry.line - 1];
      expect(line, `${entry.path}:${entry.line}`).toContain(entry.directive);
    }
  });
});
