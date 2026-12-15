import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
const documents = [
  'docs/create-site.md',
  'packages/cms-cli/template/site/README.md'
];

function firstRunBlock(relative: string) {
  const source = readFileSync(path.join(root, relative), 'utf8');
  const match =
    /<!-- first-run:start -->\n([\s\S]*?)\n<!-- first-run:end -->/u.exec(
      source
    );
  expect(match, `${relative} has no first-run block`).not.toBeNull();
  return match![1].trim();
}

describe('first-run sequence', () => {
  it('is one sequence in the guide and the starter README', () => {
    const blocks = documents.map(firstRunBlock);
    expect(new Set(blocks).size).toBe(1);
    expect(blocks[0]).toContain('pnpm run setup');
  });

  it('names a script the starter actually ships', () => {
    const manifest = JSON.parse(
      readFileSync(
        path.join(root, 'packages/cms-cli/template/site/package.json'),
        'utf8'
      )
    ) as { scripts: Record<string, string> };
    expect(manifest.scripts.setup).toBe('node scripts/setup.mjs');
  });
});
