import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  loadRecipeCatalogue,
  recipesForName,
  renderRecipeSet,
  SEAM_FILES
} from '../../packages/cms-cli/src/recipes.mjs';

/*
 * Other tests compile the composition files a creation profile gets, so they
 * import them from `tests/fixtures/profiles/<profile>`. This test keeps those
 * copies equal to what the recipes render now. After a deliberate recipe
 * change, rewrite them with UPDATE_PROFILE_FIXTURES=1.
 */
const packageDirectory = path.resolve('packages/cms-cli');
const fixtureRoot = path.resolve('tests/fixtures/profiles');
const platformVersion: string = JSON.parse(
  await readFile(path.join(packageDirectory, 'package.json'), 'utf8')
).version;
const catalogue = await loadRecipeCatalogue(packageDirectory, platformVersion);
const update = process.env.UPDATE_PROFILE_FIXTURES === '1';

// A composition file may import this sibling, so the copies carry it too.
const SIBLINGS = ['src/lib/site/consent-preference-policy.ts'];

async function expectedFiles(profile: string) {
  const rendered = await renderRecipeSet(
    catalogue,
    recipesForName(catalogue, profile)
  );
  const wanted = [...Object.values(SEAM_FILES), ...SIBLINGS];
  return wanted
    .filter((relative) => rendered.files.has(relative))
    .map((relative) => [relative, rendered.files.get(relative)!] as const);
}

describe('profile composition fixtures', () => {
  it.each([...catalogue.profiles.keys()])(
    '%s matches its recipes',
    async (profile) => {
      const files = await expectedFiles(profile);
      for (const [relative, payload] of files) {
        const target = path.join(fixtureRoot, profile, relative);
        if (update) {
          await mkdir(path.dirname(target), { recursive: true });
          await writeFile(target, payload);
        }
        expect(await readFile(target, 'utf8'), relative).toBe(
          payload.toString()
        );
      }
    }
  );

  it('keeps no fixture for a profile that no longer exists', async () => {
    expect((await readdir(fixtureRoot)).sort()).toEqual(
      [...catalogue.profiles.keys()].sort()
    );
  });
});
