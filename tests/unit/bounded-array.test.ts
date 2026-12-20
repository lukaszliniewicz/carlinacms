import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { boundedArray } from '@carlinacms/sveltekit/server/api/bounded-array';
import { reorderNavigationInputSchema } from '@carlinacms/sveltekit/server/api/contracts';

const element = z.strictObject({ name: z.string() });

describe('boundedArray', () => {
  it('refuses an over-long array with one issue before parsing any element', () => {
    const schema = z.strictObject({ items: boundedArray(element, 3) });
    const invalid = Array.from({ length: 1_000 }, () => ({ other: 1 }));

    const bounded = schema.safeParse({ items: invalid });
    expect(bounded.success).toBe(false);
    expect(bounded.error?.issues).toEqual([
      expect.objectContaining({
        code: 'too_big',
        origin: 'array',
        maximum: 3,
        path: ['items']
      })
    ]);

    const plain = z
      .strictObject({ items: z.array(element).max(3) })
      .safeParse({ items: invalid });
    // zod 4.6 checks an array's maximum before it parses elements, so the
    // plain schema now also reports a single issue. The helper keeps that
    // guarantee with its own guard rather than relying on the zod version.
    expect(plain.error?.issues.length).toBe(1);
  });

  it('keeps a required key required', () => {
    const schema = z.strictObject({ items: boundedArray(element, 3) });
    expect(schema.safeParse({}).error?.issues).toEqual([
      expect.objectContaining({ code: 'invalid_type', path: ['items'] })
    ]);
    expect(z.toJSONSchema(schema, { io: 'input' }).required).toEqual(['items']);
  });

  it('parses elements, minimums, refinements and optionality as a plain array does', () => {
    const schema = z.strictObject({
      items: boundedArray(element, 3, { min: 1 })
        .refine(
          (items) =>
            new Set(items.map(({ name }) => name)).size === items.length
        )
        .optional()
    });
    expect(schema.parse({ items: [{ name: 'a' }] })).toEqual({
      items: [{ name: 'a' }]
    });
    expect(schema.parse({})).toEqual({});
    expect(schema.safeParse({ items: [] }).error?.issues[0]?.code).toBe(
      'too_small'
    );
    expect(
      schema.safeParse({ items: [{ name: 'a' }, { name: 'a' }] }).success
    ).toBe(false);
    expect(schema.safeParse({ items: [{ name: 1 }] }).error?.issues).toEqual([
      expect.objectContaining({ path: ['items', 0, 'name'] })
    ]);
    expect(schema.safeParse({ items: 'a' }).error?.issues[0]?.code).toBe(
      'invalid_type'
    );
  });

  it('advertises the plain array JSON Schema, maxItems included', () => {
    const bounded = z.strictObject({
      items: boundedArray(element, 3, { min: 1 }).describe('Things.')
    });
    const plain = z.strictObject({
      items: z.array(element).min(1).max(3).describe('Things.')
    });
    for (const io of ['input', 'output'] as const) {
      expect(z.toJSONSchema(bounded, { io })).toEqual(
        z.toJSONSchema(plain, { io })
      );
    }
    expect(
      z.toJSONSchema(reorderNavigationInputSchema, { io: 'input' })
    ).toMatchObject({
      properties: { items: { type: 'array', minItems: 1, maxItems: 100 } }
    });
  });
});

/**
 * The `z.array` calls left in package source, by file: the helper itself, and
 * page `blocks`, which carry no length limit of their own (the request body
 * limit bounds them). A new limited array uses `boundedArray` instead.
 */
const plainArrayCalls: Readonly<Record<string, number>> = {
  'packages/cms-sveltekit/src/server/api/bounded-array.ts': 1,
  'packages/cms-sveltekit/src/server/api/contracts.ts': 1
};

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    if (entry === 'node_modules' || entry === 'dist') return [];
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.ts$/u.test(entry) ? [path] : [];
  });
}

describe('package input schemas', () => {
  it('bound every limited array with boundedArray', () => {
    const root = process.cwd();
    const found: Record<string, number> = {};
    for (const path of sourceFiles(join(root, 'packages'))) {
      const file = relative(root, path).split('\\').join('/');
      if (!/\/src\//u.test(file)) continue;
      const calls = readFileSync(path, 'utf8').match(
        // `z.array(`, `z.array<T>(` and the method form `.array()`.
        /\bz\s*\.\s*array\s*[<(]|\.\s*array\s*\(\s*\)/gu
      );
      if (calls) found[file] = calls.length;
    }
    expect(found).toEqual(plainArrayCalls);
  });
});
