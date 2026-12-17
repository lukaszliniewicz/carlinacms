import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { error } from '@sveltejs/kit';
import type { CorePageContent } from '@carlinacms/core/content-types';
import { projectResponsiveImageSource } from '@carlinacms/sveltekit/server/responsive-media';
import { siteContent } from '../content';
import { siteCmsRegistry } from '../registry';

/** What `pnpm media:derive` made for one image of content/media.json. */
export interface DerivedMediaAsset {
  readonly sha256: string;
  /** Identity of the recipes the derivatives were made with. */
  readonly recipes: string;
  readonly width: number;
  readonly height: number;
  readonly extension: string;
  readonly variants: readonly {
    readonly kind: string;
    readonly format: string;
    readonly width: number;
  }[];
  readonly social: boolean;
  readonly files: readonly string[];
}

export interface DerivedMediaManifest {
  readonly formatVersion: 1;
  readonly assets: Record<string, DerivedMediaAsset>;
}

export const derivedMediaRoot = path.resolve('static/media');
export const derivedMediaManifestPath = path.join(
  derivedMediaRoot,
  'derived.json'
);

let manifest: DerivedMediaManifest | undefined;
let manifestTime = -1;

function derivedAsset(key: string): DerivedMediaAsset {
  // Read again when pnpm media:derive rewrites it, so a running development
  // server needs no restart.
  const time = existsSync(derivedMediaManifestPath)
    ? statSync(derivedMediaManifestPath).mtimeMs
    : 0;
  if (time !== manifestTime) {
    manifest = undefined;
    manifestTime = time;
  }
  manifest ??= existsSync(derivedMediaManifestPath)
    ? (JSON.parse(
        readFileSync(derivedMediaManifestPath, 'utf8')
      ) as DerivedMediaManifest)
    : { formatVersion: 1, assets: {} };
  const asset = manifest.assets[key];
  if (!asset) {
    error(
      500,
      `The image "${key}" has no derivatives yet; run pnpm media:derive.`
    );
  }
  return asset;
}

/**
 * On the static tier a page's hero and social image come from the files
 * `pnpm media:derive` wrote under /media/<key>/, projected by the engine's
 * own responsive-image function, so the page renders the same <picture> as
 * the full tier serves from its media library.
 */
export function withStaticMedia<Page extends CorePageContent<string>>(
  page: Page
): Page {
  const keys = siteContent.pageMedia.get(page.id);
  if (!keys) return page;
  const hero = keys.hero ? derivedAsset(keys.hero) : undefined;
  const social =
    keys.social && derivedAsset(keys.social).social ? keys.social : undefined;
  return {
    ...page,
    ...(hero && keys.hero
      ? {
          hero: `/media/${keys.hero}/original.${hero.extension}`,
          heroMedia: projectResponsiveImageSource(
            { id: keys.hero, width: hero.width, height: hero.height },
            hero.variants,
            siteCmsRegistry.mediaDerivatives,
            `/media/${keys.hero}/original.${hero.extension}`
          )
        }
      : {}),
    ...(social
      ? { seo: { ...page.seo, socialImage: `/media/${social}/social.jpg` } }
      : {})
  };
}
