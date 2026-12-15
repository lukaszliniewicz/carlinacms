import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';

describe('generated input validation patterns', () => {
  it.each([
    [
      'recipes/booking/with/consent/files/src/routes/[locale]/booking/+page.svelte',
      '[A-Za-z]{2}'
    ],
    [
      '../../cms-sveltekit/src/components/admin/AdminTwoFactor.svelte',
      '[0-9]{6}'
    ]
  ])('preserves regex quantifiers when compiling %s', (file, pattern) => {
    const source = readFileSync(`packages/cms-cli/template/${file}`, 'utf8');
    const output = compile(source, { generate: 'server' }).js.code;
    expect(output).toContain(`pattern="${pattern}"`);
  });
});
