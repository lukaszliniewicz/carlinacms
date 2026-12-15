import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Verification-only view of what a creation profile adds, derived from the
// packaged recipes by the packed CLI's own renderer. It never writes a site.
async function recipeModule(packageDirectory) {
  const [{ version }, recipes] = await Promise.all([
    readFile(path.join(packageDirectory, 'package.json'), 'utf8').then(
      JSON.parse
    ),
    import(pathToFileURL(path.join(packageDirectory, 'src/recipes.mjs')).href)
  ]);
  const catalogue = await recipes.loadRecipeCatalogue(
    packageDirectory,
    version
  );
  return { recipes, catalogue };
}

function viewOf(id, rendered) {
  return {
    id,
    dependencies: rendered.dependencies,
    schema: { owners: rendered.owners },
    env: rendered.env,
    scripts: rendered.scripts,
    files: [...rendered.files.keys()]
      .sort()
      .map((target) => ({ source: target, target }))
  };
}

/** Everything the named creation profile writes into a site. */
export async function readStarterManifest(packageDirectory, id) {
  const { recipes, catalogue } = await recipeModule(packageDirectory);
  const rendered = await recipes.renderRecipeSet(
    catalogue,
    recipes.recipesForName(catalogue, id)
  );
  return viewOf(id, rendered);
}

/**
 * What `id` adds on top of `baseId`: the dependencies, schema owners,
 * settings, scripts and files that differ between the two compositions.
 */
export async function readStarterLayer(packageDirectory, id, baseId) {
  const { recipes, catalogue } = await recipeModule(packageDirectory);
  const render = (name) =>
    recipes.renderRecipeSet(catalogue, recipes.recipesForName(catalogue, name));
  const [full, base] = await Promise.all([render(id), render(baseId)]);
  const added = (next, previous) =>
    Object.fromEntries(
      Object.entries(next).filter(
        ([key, value]) =>
          JSON.stringify(value) !== JSON.stringify(previous[key])
      )
    );
  return {
    ...viewOf(id, {
      dependencies: added(full.dependencies, base.dependencies),
      owners: added(full.owners, base.owners),
      env: added(full.env, base.env),
      scripts: added(full.scripts, base.scripts),
      files: new Map(
        [...full.files].filter(
          ([target, payload]) => !base.files.get(target)?.equals(payload)
        )
      )
    }),
    extends: baseId
  };
}

/** What `carlinacms.recipes` records for the named profile: its recipes, sorted. */
export async function readStarterRecipes(packageDirectory, id) {
  const { recipes, catalogue } = await recipeModule(packageDirectory);
  return [
    ...recipes.resolveRecipeSet(
      catalogue,
      recipes.recipesForName(catalogue, id)
    )
  ].sort();
}
