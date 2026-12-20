import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('customization guide consumer recipes', () => {
  it('executes the documented surface, data block and theme through supported public exports', async () => {
    const root = process.cwd();
    const source = await readFile(
      path.join(root, 'docs/implementation-authoring.md'),
      'utf8'
    );
    const recipes = [...source.matchAll(/```ts\n([\s\S]*?)\n```/gu)]
      .map((match) => match[1])
      .filter((block) =>
        /export const (?:homeCopy|callToActionBlock|theme)\b/u.test(block)
      );
    expect(recipes).toHaveLength(3);
    const scratch = path.join(root, '.temp/maintenance');
    await mkdir(scratch, { recursive: true });
    const directory = await mkdtemp(path.join(scratch, 'customization-guide-'));
    try {
      const program = path.join(directory, 'consumer.ts');
      await writeFile(
        program,
        recipes.join('\n') +
          `
import { strict as assert } from 'node:assert';
import { createCmsRegistry, CMS_ENGINE_VERSION } from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
const registry = createCmsRegistry({
  engineVersion: CMS_ENGINE_VERSION,
  modules: [coreCmsModule, {
    id: 'example', label: 'Example', version: '1.0.0',
    engineVersion: '^' + CMS_ENGINE_VERSION,
    dependencies: [{ id: 'core', version: '^1.0.0' }],
    editableSurfaces: [homeCopy],
    blocks: [callToActionBlock]
  }]
});
assert(registry.editableSurfaces.some(surface => surface.id === homeCopy.id));
assert(registry.blocks.some(block => block.kind === 'call-to-action' && block.fields?.length === 1));
assert(theme.tokens.some(token => token.id === 'color.primary' && token.editable));
assert(theme.tokens.some(token => token.id === 'color.background' && !token.editable));
console.log('customization-recipes-accepted');
`
      );
      const result = spawnSync(process.execPath, ['--import', 'tsx', program], {
        cwd: root,
        encoding: 'utf8',
        timeout: 20_000,
        env: { ...process.env, DATABASE_URL: '' }
      });
      expect(result.error).toBeUndefined();
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout.trim()).toBe('customization-recipes-accepted');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
