import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BASE_THEME_TOKEN_IDS } from '@carlinacms/core/theme';

const root = fileURLToPath(new URL('../../', import.meta.url));
const skipped = new Set(['node_modules', 'dist', 'build', '.svelte-kit']);

function styledFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return skipped.has(entry.name) ? [] : styledFiles(target);
    }
    return /\.(?:css|svelte)$/u.test(entry.name) ? [target] : [];
  });
}

describe('theme variables', () => {
  // A misspelt or invented variable falls back silently, so the component
  // stops following the theme and nothing reports it.
  it('are only used where the theme vocabulary declares them', () => {
    const declared = new Set(
      BASE_THEME_TOKEN_IDS.map((id) => `--cms-${id.replaceAll('.', '-')}`)
    );
    const unknown = styledFiles(path.join(root, 'packages')).flatMap((file) =>
      [
        ...readFileSync(file, 'utf8').matchAll(
          /--cms-(?:color|typography|shape)-[\w-]+/gu
        )
      ]
        .filter(([variable]) => !declared.has(variable))
        .map(([variable]) => `${path.relative(root, file)}: ${variable}`)
    );
    expect(unknown).toEqual([]);
  });

  it('carry every colour of the starter, so its dark theme stays legible', () => {
    const css = readFileSync(
      path.join(root, 'packages/cms-cli/template/site/src/app.css'),
      'utf8'
    );
    const words = [
      ...css
        .replaceAll(/\/\*[\s\S]*?\*\//gu, '')
        .replaceAll(/var\([^()]*\)/gu, '')
        .matchAll(
          /[{;]\s*(?:color|background|border|outline|fill|stroke)[a-z-]*:([^;}]+)/gu
        )
    ].flatMap(([, value]) => value.match(/(?<![\w-])[a-z#][\w-]*/giu) ?? []);
    const notColours = new Set([
      ...['none', 'solid', 'transparent', 'inherit'],
      ...['radial-gradient', 'linear-gradient', 'circle', 'at']
    ]);
    expect(words.filter((word) => !notColours.has(word))).toEqual([]);
  });
});
