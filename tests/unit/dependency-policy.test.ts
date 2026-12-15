import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('dependency policy', () => {
  it('does not allow floating latest dependency ranges', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
    ) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const floating = Object.entries({
      ...manifest.dependencies,
      ...manifest.devDependencies
    }).filter(([, range]) => range === 'latest' || range === '*');
    expect(floating).toEqual([]);
  });
});
