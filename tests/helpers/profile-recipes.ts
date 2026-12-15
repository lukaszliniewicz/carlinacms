import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  applyRecipes,
  loadRecipeCatalogue,
  recipesForName,
  renderRecipeSet,
  resolveRecipeSet
} from '../../packages/cms-cli/src/recipes.mjs';

const packageDirectory = path.resolve('packages/cms-cli');
const platformVersion: string = JSON.parse(
  await readFile(path.join(packageDirectory, 'package.json'), 'utf8')
).version;
const catalogue = await loadRecipeCatalogue(packageDirectory, platformVersion);

/** The recipe set a creation profile names, requirements included. */
function profileRecipes(profile: string): string[] {
  return resolveRecipeSet(catalogue, recipesForName(catalogue, profile));
}

/** What `carlinacms.recipes` records for a profile: its recipes, sorted. */
export function recordedRecipes(profile: string): string[] {
  return [...profileRecipes(profile)].sort();
}

/** Create the profile's files in a copied starter, as `create --with` does. */
export async function materializeProfile(
  targetDirectory: string,
  profile: string
) {
  return applyRecipes({
    targetDirectory,
    packageDirectory,
    platformVersion,
    add: recipesForName(catalogue, profile)
  });
}

/**
 * The profile's merged declarations in the shape the former per-profile
 * manifests had: dependencies, schema owners, environment, scripts and files.
 */
export async function profileManifest(profile: string) {
  const rendered = await renderRecipeSet(catalogue, profileRecipes(profile));
  return {
    dependencies: rendered.dependencies as Record<string, string>,
    schema: {
      owners: rendered.owners as Record<
        string,
        { schemaVersion: number; adoptedMigrations: string[] }
      >
    },
    env: rendered.env as Record<string, string>,
    scripts: rendered.scripts as Record<string, string>,
    files: [...rendered.files.keys()].sort().map((target) => ({ target }))
  };
}
