// The static tier's image derivatives: for every raster image in
// content/media.json, the responsive widths and formats the site's media
// recipes plan (the same encoder the full tier's media worker uses), the
// original, and a 1200 px JPEG for social previews, under static/media/<key>/.
// static/media/derived.json records them for the page loader. An image whose
// file and recipes have not changed is skipped. `pnpm build` runs this first
// on the static tier; the full tier makes derivatives in its media worker.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { planMediaDerivatives } from '@carlinacms/core/media-derivatives';
import { renderMediaDerivative } from '@carlinacms/media/server/derivative-rendering';
import { siteContent } from '../src/lib/site/content';
import { siteCmsRegistry } from '../src/lib/site/registry';
import {
  derivedMediaManifestPath,
  derivedMediaRoot,
  type DerivedMediaAsset,
  type DerivedMediaManifest
} from '../src/lib/site/server/static-media';

const rasterExtensions: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif'
};
const concurrency = 2;

const recipes = siteCmsRegistry.mediaDerivatives.filter(
  (recipe) => recipe.kind === 'responsive'
);
const recipeIdentity = createHash('sha256')
  .update(JSON.stringify(recipes))
  .digest('hex');

const previous: DerivedMediaManifest = existsSync(derivedMediaManifestPath)
  ? (JSON.parse(
      await readFile(derivedMediaManifestPath, 'utf8')
    ) as DerivedMediaManifest)
  : { formatVersion: 1, assets: {} };

/**
 * An image's own folder under static/media. Content keys are single safe
 * names, but this script deletes folders, so it checks again, keys read
 * back from derived.json included.
 */
function mediaDirectory(key: string) {
  const directory = path.resolve(derivedMediaRoot, key);
  if (path.dirname(directory) !== derivedMediaRoot) {
    throw new Error(`The media key "${key}" is not a single folder name.`);
  }
  return directory;
}

async function derive(
  asset: (typeof siteContent.media)[number]
): Promise<DerivedMediaAsset> {
  const extension = rasterExtensions[asset.mimeType.toLowerCase()];
  const directory = mediaDirectory(asset.key);
  const cached = previous.assets[asset.key];
  if (
    cached &&
    cached.sha256 === asset.sha256.toLowerCase() &&
    cached.recipes === recipeIdentity &&
    cached.files.every((file) => existsSync(path.join(directory, file)))
  ) {
    return cached;
  }
  const source = await readFile(
    path.resolve('content/media', ...asset.file.split('/'))
  );
  const sha256 = createHash('sha256').update(source).digest('hex');
  if (sha256 !== asset.sha256.toLowerCase()) {
    throw new Error(
      `content/media/${asset.file} does not match its SHA-256 in media.json; run pnpm content:verify.`
    );
  }
  const metadata = await sharp(source).rotate().metadata();
  const width = metadata.autoOrient?.width ?? metadata.width;
  const height = metadata.autoOrient?.height ?? metadata.height;
  if (!width || !height) {
    throw new Error(`content/media/${asset.file} has no readable dimensions.`);
  }

  await rm(directory, { recursive: true, force: true });
  await mkdir(directory, { recursive: true });
  const files = [`original.${extension}`];
  await writeFile(path.join(directory, files[0]), source);
  const variants: DerivedMediaAsset['variants'][number][] = [];
  for (const plan of planMediaDerivatives(recipes, width)) {
    const rendered = await renderMediaDerivative(source, plan);
    const file = `${rendered.width}.${plan.format.extension}`;
    await writeFile(path.join(directory, file), rendered.data);
    files.push(file);
    variants.push({
      kind: plan.kind,
      format: plan.format.format,
      width: rendered.width
    });
  }
  const jpeg = recipes
    .flatMap((recipe) => recipe.formats)
    .find((format) => format.format === 'jpeg');
  if (jpeg) {
    const social = await renderMediaDerivative(source, {
      width: Math.min(1200, width),
      format: jpeg
    });
    await writeFile(path.join(directory, 'social.jpg'), social.data);
    files.push('social.jpg');
  }
  return {
    sha256,
    recipes: recipeIdentity,
    width,
    height,
    extension,
    variants,
    social: files.includes('social.jpg'),
    files
  };
}

const assets = siteContent.media.filter(
  (asset) => rasterExtensions[asset.mimeType.toLowerCase()]
);
const derived: DerivedMediaManifest = { formatVersion: 1, assets: {} };
let made = 0;
for (let index = 0; index < assets.length; index += concurrency) {
  const batch = assets.slice(index, index + concurrency);
  const results = await Promise.all(batch.map(derive));
  batch.forEach((asset, position) => {
    const result = results[position];
    if (result !== previous.assets[asset.key]) made += 1;
    derived.assets[asset.key] = result;
  });
}
// Images no longer in media.json leave the build.
for (const key of Object.keys(previous.assets)) {
  if (!derived.assets[key]) {
    await rm(mediaDirectory(key), {
      recursive: true,
      force: true
    });
  }
}
await mkdir(derivedMediaRoot, { recursive: true });
await writeFile(
  derivedMediaManifestPath,
  `${JSON.stringify(derived, null, 2)}\n`,
  'utf8'
);
console.log(
  `Media derivatives: ${assets.length} image${assets.length === 1 ? '' : 's'}, ${made} rendered, ${assets.length - made} unchanged.`
);
