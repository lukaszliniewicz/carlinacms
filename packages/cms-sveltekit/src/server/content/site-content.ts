import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { CorePageContent, NavItem } from '@carlinacms/core/content-types';
import { boundedArray } from '../api/bounded-array';
import {
  createsRedirectLoop,
  routedRedirectSource
} from '../redirect-validation';

/**
 * A site's repository content: pages, navigation, settings, redirects and
 * the media manifest, as JSON files an agent edits. The static build, the
 * development fallback, the full tier's seed and `content:verify` all read
 * them through `parseSiteContent`, so the tiers cannot disagree on what a
 * page is. Ids, page groups, translation sources and navigation addresses
 * are derived here; nothing in the files repeats them.
 */

const keyPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/**
 * Images the derivative pipeline encodes. SVG is stored sanitized, so its
 * stored checksum is not the file's and the seed could not link it.
 */
const rasterTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif'
]);
const localePattern = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

const contentKey = z
  .string()
  .max(40)
  .regex(keyPattern, 'Use lower-case letters, digits and single hyphens.');
// One safe name: the static build writes each image under static/media/<key>.
const mediaKey = z
  .string()
  .max(100)
  .regex(
    /^[A-Za-z0-9](?:[A-Za-z0-9_-]|\.(?!\.))*$/u,
    'Use letters, digits, hyphens, underscores and single dots.'
  );
const text = (max: number) => z.string().max(max);
const requiredText = (max: number) => z.string().trim().min(1).max(max);
const isoDate = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);

const seoSchema = z.strictObject({
  title: requiredText(180).optional(),
  description: requiredText(320),
  socialTitle: requiredText(180).optional(),
  socialDescription: requiredText(320).optional(),
  socialImage: mediaKey.optional(),
  socialImageAlt: requiredText(500).optional(),
  excludeFromSearch: z.boolean().optional()
});

const translationSchema = z.strictObject({
  slug: z.union([z.literal(''), z.string().max(180).regex(slugPattern)]),
  draft: z.boolean().optional(),
  updatedAt: isoDate,
  publishedAt: isoDate.optional(),
  eyebrow: requiredText(120).optional(),
  title: requiredText(180),
  introduction: text(2000),
  body: text(200_000),
  heroAlt: requiredText(500).optional(),
  seo: seoSchema
});

const heroSchema = z.strictObject({
  media: mediaKey,
  decorative: z.boolean().optional(),
  variant: z.enum(['split', 'overlay']).optional(),
  focalX: z.number().min(0).max(100).optional(),
  focalY: z.number().min(0).max(100).optional()
});

const pageSchema = z.strictObject({
  key: contentKey,
  kind: z.string().min(1).max(32).optional(),
  sourceLocale: z.string().regex(localePattern).optional(),
  untranslated: boundedArray(z.string().regex(localePattern), 50).optional(),
  hero: heroSchema.optional(),
  translations: z.record(z.string().regex(localePattern), translationSchema)
});

export const sitePagesFileSchema = z.strictObject({
  $schema: z.string().optional(),
  pages: boundedArray(pageSchema, 1000)
});

// No backslash: a browser reads `/\host` as another site.
const sitePath = z
  .string()
  .max(500)
  .regex(
    // Hosts read `*` and `/:name` in _redirects as patterns.
    /^\/(?!\/)(?!.*\/:)[^\s?#\\*]*$/u,
    'Use a site path that starts with one "/", without "*" or "/:".'
  );

/** The rules `pnpm media:manifest` applies to a file path, checked earlier. */
const mediaFilePath = z
  .string()
  .min(1)
  .max(4096)
  .refine(
    (file) =>
      !/[\\\0]/u.test(file) &&
      !/^(?:\/|[a-z]:)/iu.test(file) &&
      file.split('/').every((part) => part && part !== '.' && part !== '..'),
    'Use a relative path inside content/media, with "/" between folders.'
  );

const navigationItemSchema = z.union([
  z.strictObject({
    key: contentKey.optional(),
    page: contentKey,
    labels: z.record(z.string().regex(localePattern), requiredText(120))
  }),
  z.strictObject({
    key: contentKey,
    // Another site, or an address of this one that is not a page in
    // pages.json, such as a module's listing.
    href: z.union([z.url({ protocol: /^https$/ }).max(500), sitePath]),
    labels: z.record(z.string().regex(localePattern), requiredText(120))
  })
]);

export const siteNavigationFileSchema = z.strictObject({
  $schema: z.string().optional(),
  areas: z.record(
    z.string().min(1).max(20).regex(keyPattern),
    boundedArray(navigationItemSchema, 100)
  )
});

export const siteSettingsFileSchema = z.strictObject({
  $schema: z.string().optional(),
  locales: z.record(
    z.string().regex(localePattern),
    z.record(z.string(), z.unknown())
  )
});

export const siteRedirectsFileSchema = z.strictObject({
  $schema: z.string().optional(),
  redirects: boundedArray(
    z.strictObject({
      from: sitePath,
      to: sitePath,
      // Both supported static hosts understand 301 and 302; Netlify does
      // not support 307 and does not document 308.
      status: z.union([z.literal(301), z.literal(302)]).optional()
    }),
    1000
  )
});

/** The full tier's `media:manifest` format, read here only for its keys. */
export const siteMediaFileSchema = z.strictObject({
  schemaVersion: z.literal(1),
  assets: boundedArray(
    z.strictObject({
      key: mediaKey,
      file: mediaFilePath,
      sha256: z.string().regex(/^[a-f0-9]{64}$/i),
      mimeType: z.string().max(120),
      alt: z.record(z.string(), z.string().max(500)),
      sourceUrl: z.string().optional(),
      credit: z.string().optional(),
      usages: boundedArray(z.unknown(), 100).optional()
    }),
    500
  )
});

export type SiteMediaAsset = z.infer<
  typeof siteMediaFileSchema
>['assets'][number];

export interface SiteContentFiles {
  readonly pages: unknown;
  readonly navigation: unknown;
  readonly settings: unknown;
  readonly redirects?: unknown;
  readonly media?: unknown;
}

export interface SiteContentOptions {
  /** The site's seed prefix: page ids start with it. */
  readonly idPrefix: string;
  /** Every locale the site defines, primary first or not. */
  readonly locales: readonly string[];
  readonly primaryLocale: string;
  /** Page kinds the registry declares. Defaults to `standard` only. */
  readonly pageKinds?: readonly string[];
  /** Used in default SEO titles and social image alt text. */
  readonly siteName: string;
  /** The social image a page without one of its own shares. */
  readonly defaultSocialImage?: string;
}

export interface SiteContentRedirect {
  readonly from: string;
  readonly to: string;
  readonly status: 301 | 302;
}

/** The media keys a page uses; each tier turns them into its own URLs. */
export interface SitePageMedia {
  readonly hero?: string;
  readonly social?: string;
}

export interface SiteContent {
  /** Every translation, drafts included, in file order. */
  readonly pages: readonly CorePageContent<string>[];
  readonly navigation: readonly NavItem[];
  readonly settings: Readonly<Record<string, Record<string, unknown>>>;
  readonly redirects: readonly SiteContentRedirect[];
  readonly media: readonly SiteMediaAsset[];
  /** Media keys by page id. */
  readonly pageMedia: ReadonlyMap<string, SitePageMedia>;
}

export interface SiteContentProblem {
  /** The file and the JSON path inside it, such as `pages.json: pages[2].key`. */
  readonly path: string;
  readonly message: string;
}

export class SiteContentError extends Error {
  readonly problems: readonly SiteContentProblem[];

  constructor(problems: readonly SiteContentProblem[]) {
    super(
      `The site content has ${problems.length} problem${
        problems.length === 1 ? '' : 's'
      }:\n${problems.map((problem) => `- ${problem.path}: ${problem.message}`).join('\n')}`
    );
    this.name = 'SiteContentError';
    this.problems = problems;
  }
}

const formatPath = (file: string, path: readonly PropertyKey[]) =>
  `${file}${path.length ? ': ' : ''}${path
    .map((part, index) =>
      typeof part === 'number'
        ? `[${part}]`
        : `${index ? '.' : ''}${String(part)}`
    )
    .join('')}`;

function parseFile<Schema extends z.ZodType>(
  file: string,
  schema: Schema,
  value: unknown,
  problems: SiteContentProblem[]
): z.infer<Schema> | undefined {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  for (const issue of result.error.issues) {
    problems.push({
      path: formatPath(file, issue.path),
      message: issue.message
    });
  }
  return undefined;
}

/**
 * Row ids are at most 36 characters. A readable id is kept when it fits;
 * otherwise a stable hash of the same parts stands in.
 */
function fittedId(readable: string, prefix: string, parts: readonly string[]) {
  if (readable.length <= 36) return readable;
  const digest = createHash('sha256').update(parts.join('\0')).digest('hex');
  return `${prefix}-${digest}`.slice(0, 36);
}

export const sitePageId = (idPrefix: string, key: string, locale: string) =>
  fittedId(`${idPrefix}-${key}-${locale}`, idPrefix, ['page', key, locale]);

export const sitePageGroupId = (idPrefix: string, key: string) =>
  fittedId(`${idPrefix}-group-${key}`, idPrefix, ['group', key]);

/**
 * Navigation ids. The primary area keeps the shorter form the first starter
 * used, so existing rows keep their ids; other areas name the area, because
 * one page can be linked from several.
 */
const navigationId = (area: string, locale: string, key: string) =>
  area === 'primary'
    ? fittedId(`nav-${locale}-${key}`, 'nav', [locale, key])
    : fittedId(`nav-${area}-${locale}-${key}`, 'nav', [area, locale, key]);

const timestamp = (value: string) =>
  value.length === 10
    ? `${value}T00:00:00.000Z`
    : new Date(value).toISOString();

/**
 * One key per address as the site routes it: escapes decoded and a trailing
 * slash dropped (`routedRedirectSource`), then letter case and accents
 * folded, as the redirect and publication columns compare them.
 */
export const siteAddressKey = (path: string) =>
  routedRedirectSource(path)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

/** The public path of a page: `/<locale>` or `/<locale>/<slug>`. */
export const sitePagePath = (page: { locale: string; slug: string }) =>
  page.slug ? `/${page.locale}/${page.slug}` : `/${page.locale}`;

/**
 * Parses and checks the content files. Throws a `SiteContentError` that lists
 * every problem, so one run of `content:verify` or a build reports them all.
 */
export function parseSiteContent(
  files: SiteContentFiles,
  options: SiteContentOptions
): SiteContent {
  // A longer prefix would leave too little of the hash in a fitted id.
  if (options.idPrefix.length > 20) {
    throw new Error('The site content id prefix is at most 20 characters.');
  }
  const problems: SiteContentProblem[] = [];
  const pagesFile = parseFile(
    'pages.json',
    sitePagesFileSchema,
    files.pages,
    problems
  );
  const navigationFile = parseFile(
    'navigation.json',
    siteNavigationFileSchema,
    files.navigation,
    problems
  );
  const settingsFile = parseFile(
    'settings.json',
    siteSettingsFileSchema,
    files.settings,
    problems
  );
  const redirectsFile =
    files.redirects === undefined
      ? { redirects: [] }
      : parseFile(
          'redirects.json',
          siteRedirectsFileSchema,
          files.redirects,
          problems
        );
  const mediaFile =
    files.media === undefined
      ? { schemaVersion: 1 as const, assets: [] }
      : parseFile('media.json', siteMediaFileSchema, files.media, problems);
  if (
    !pagesFile ||
    !navigationFile ||
    !settingsFile ||
    !redirectsFile ||
    !mediaFile
  ) {
    throw new SiteContentError(problems);
  }

  const locales = new Set(options.locales);
  const kinds = new Set(options.pageKinds ?? ['standard']);
  const mediaByKey = new Map<string, SiteMediaAsset>();
  const mediaByHash = new Map<string, string>();
  mediaFile.assets.forEach((asset, index) => {
    if (mediaByKey.has(asset.key)) {
      problems.push({
        path: formatPath('media.json', ['assets', index, 'key']),
        message: `The media key "${asset.key}" is used twice.`
      });
    }
    mediaByKey.set(asset.key, asset);
    // The library keeps one asset per file, so a second key could never be
    // linked to it.
    const hash = asset.sha256.toLowerCase();
    const sameFile = mediaByHash.get(hash);
    if (sameFile) {
      problems.push({
        path: formatPath('media.json', ['assets', index, 'sha256']),
        message: `The same file is already listed as "${sameFile}"; use that key.`
      });
    }
    mediaByHash.set(hash, asset.key);
    for (const locale of Object.keys(asset.alt)) {
      if (!locales.has(locale)) {
        problems.push({
          path: formatPath('media.json', ['assets', index, 'alt', locale]),
          message: `The site defines no locale "${locale}".`
        });
      }
    }
  });

  // The stored SEO title is at most 255 characters.
  const defaultSeoTitle = (title: string) => {
    const withSite = `${title} | ${options.siteName}`;
    return withSite.length <= 255 ? withSite : title;
  };
  const pages: CorePageContent<string>[] = [];
  const pageMedia = new Map<string, SitePageMedia>();
  const pagePaths = new Map<string, string>();
  const pageKeys = new Map<string, (typeof pagesFile.pages)[number]>();
  const slugOwners = new Map<string, string>();

  pagesFile.pages.forEach((page, pageIndex) => {
    const at = (...path: PropertyKey[]) =>
      formatPath('pages.json', ['pages', pageIndex, ...path]);
    if (pageKeys.has(page.key)) {
      problems.push({
        path: at('key'),
        message: `The page key "${page.key}" is used twice.`
      });
      return;
    }
    pageKeys.set(page.key, page);
    const kind = page.kind ?? 'standard';
    if (!kinds.has(kind)) {
      problems.push({
        path: at('kind'),
        message: `The site declares no page kind "${kind}". Kinds: ${[...kinds].join(', ')}.`
      });
    }
    const translationLocales = Object.keys(page.translations);
    for (const locale of translationLocales) {
      if (!locales.has(locale)) {
        problems.push({
          path: at('translations', locale),
          message: `The site defines no locale "${locale}".`
        });
      }
    }
    const exempt = new Set(page.untranslated ?? []);
    for (const locale of locales) {
      if (!page.translations[locale] && !exempt.has(locale)) {
        problems.push({
          path: at('translations'),
          message: `The page has no "${locale}" translation. Add one, or list the locale in "untranslated".`
        });
      }
      if (page.translations[locale] && exempt.has(locale)) {
        problems.push({
          path: at('untranslated'),
          message: `"${locale}" is listed as untranslated but has a translation.`
        });
      }
    }
    const sourceLocale =
      page.sourceLocale ??
      (page.translations[options.primaryLocale]
        ? options.primaryLocale
        : translationLocales[0]);
    if (!sourceLocale || !page.translations[sourceLocale]) {
      problems.push({
        path: at('sourceLocale'),
        message: 'The source locale has no translation.'
      });
      return;
    }
    if (page.key === 'home') {
      for (const [locale, translation] of Object.entries(page.translations)) {
        if (translation.slug !== '') {
          problems.push({
            path: at('translations', locale, 'slug'),
            message: 'The home page has the empty slug.'
          });
        }
      }
    }
    if (page.hero) {
      const asset = mediaByKey.get(page.hero.media);
      if (!asset) {
        problems.push({
          path: at('hero', 'media'),
          message: `media.json has no asset "${page.hero.media}".`
        });
      } else if (!rasterTypes.has(asset.mimeType.toLowerCase())) {
        problems.push({
          path: at('hero', 'media'),
          message: 'A hero is a raster image (JPEG, PNG, WebP or AVIF).'
        });
      }
    }

    const groupId = sitePageGroupId(options.idPrefix, page.key);
    const sourceId = sitePageId(options.idPrefix, page.key, sourceLocale);
    for (const [locale, translation] of Object.entries(page.translations)) {
      if (page.key !== 'home' && translation.slug === '') {
        problems.push({
          path: at('translations', locale, 'slug'),
          message: 'Only the page with the key "home" has the empty slug.'
        });
      }
      const slugIdentity = `${locale}\0${translation.slug}`;
      const owner = slugOwners.get(slugIdentity);
      if (owner) {
        problems.push({
          path: at('translations', locale, 'slug'),
          message: `The "${locale}" slug "${translation.slug}" is also used by "${owner}".`
        });
      }
      slugOwners.set(slugIdentity, page.key);

      const heroAsset = page.hero ? mediaByKey.get(page.hero.media) : undefined;
      const heroAlt =
        translation.heroAlt ?? heroAsset?.alt[locale]?.trim() ?? undefined;
      if (page.hero && !page.hero.decorative && !heroAlt) {
        problems.push({
          path: at('translations', locale, 'heroAlt'),
          message:
            'A hero that is not decorative needs alternative text here or in media.json.'
        });
      }
      const socialKey = translation.seo.socialImage;
      if (socialKey) {
        const asset = mediaByKey.get(socialKey);
        if (!asset) {
          problems.push({
            path: at('translations', locale, 'seo', 'socialImage'),
            message: `media.json has no asset "${socialKey}".`
          });
        } else if (!rasterTypes.has(asset.mimeType.toLowerCase())) {
          problems.push({
            path: at('translations', locale, 'seo', 'socialImage'),
            message:
              'A social image is a raster image (JPEG, PNG, WebP or AVIF).'
          });
        }
      }

      const id = sitePageId(options.idPrefix, page.key, locale);
      const isSource = locale === sourceLocale;
      const updatedAt = timestamp(translation.updatedAt);
      const published = translation.draft !== true;
      const socialImageAlt =
        translation.seo.socialImageAlt ??
        (socialKey
          ? mediaByKey.get(socialKey)?.alt[locale]?.trim()
          : undefined) ??
        options.siteName;
      pages.push({
        id,
        seedKey: `page:${page.key}`,
        pageGroupId: groupId,
        locale,
        slug: translation.slug,
        kind,
        status: published ? 'published' : 'draft',
        translationStatus: 'current',
        ...(isSource
          ? {}
          : { sourcePageId: sourceId, sourceRevisionNumber: 1 }),
        h1: translation.title,
        ...(translation.eyebrow ? { eyebrow: translation.eyebrow } : {}),
        introduction: translation.introduction,
        bodyHtml: translation.body,
        ...(page.hero
          ? {
              heroVariant: page.hero.variant ?? 'split',
              ...(heroAlt ? { heroAlt } : {}),
              heroDecorative: page.hero.decorative ?? false,
              heroFocalX: page.hero.focalX ?? 50,
              heroFocalY: page.hero.focalY ?? 50
            }
          : {}),
        seo: {
          title: translation.seo.title ?? defaultSeoTitle(translation.title),
          description: translation.seo.description,
          ...(translation.seo.socialTitle
            ? { socialTitle: translation.seo.socialTitle }
            : {}),
          ...(translation.seo.socialDescription
            ? { socialDescription: translation.seo.socialDescription }
            : {}),
          ...(!socialKey && options.defaultSocialImage
            ? { socialImage: options.defaultSocialImage }
            : {}),
          socialImageAlt,
          ...(translation.seo.excludeFromSearch
            ? { excludeFromSearch: true }
            : {})
        },
        updatedAt,
        ...(published
          ? {
              publishedAt: translation.publishedAt
                ? timestamp(translation.publishedAt)
                : updatedAt
            }
          : {}),
        lockVersion: 1
      });
      if (page.hero || socialKey) {
        pageMedia.set(id, {
          ...(page.hero ? { hero: page.hero.media } : {}),
          ...(socialKey ? { social: socialKey } : {})
        });
      }
      if (published)
        pagePaths.set(
          `${page.key}\0${locale}`,
          sitePagePath({ locale, slug: translation.slug })
        );
    }
  });

  // Keys and locale codes both contain hyphens, so two pages can derive the
  // same id (`a-b` in `pl` and `a` in `b-pl`). Report it rather than let the
  // seed write one over the other.
  const pageIds = new Map<string, string>();
  for (const page of pages) {
    const label = `the "${page.locale}" page "${page.seedKey?.slice('page:'.length)}"`;
    const other = pageIds.get(page.id);
    if (other) {
      problems.push({
        path: 'pages.json',
        message: `${other} and ${label} derive the same id "${page.id}"; rename one key.`
      });
    }
    pageIds.set(page.id, label);
  }

  const navigation: NavItem[] = [];
  for (const [area, items] of Object.entries(navigationFile.areas)) {
    const keys = new Set<string>();
    items.forEach((item, index) => {
      const at = (...path: PropertyKey[]) =>
        formatPath('navigation.json', ['areas', area, index, ...path]);
      const key = item.key ?? ('page' in item ? item.page : '');
      if (keys.has(key)) {
        problems.push({
          path: at('key'),
          message: `The key "${key}" is used twice in "${area}".`
        });
      }
      keys.add(key);
      if ('page' in item && !pageKeys.has(item.page)) {
        problems.push({
          path: at('page'),
          message: `pages.json has no page "${item.page}".`
        });
        return;
      }
      for (const [locale, label] of Object.entries(item.labels)) {
        if (!locales.has(locale)) {
          problems.push({
            path: at('labels', locale),
            message: `The site defines no locale "${locale}".`
          });
          continue;
        }
        let href: string;
        if ('page' in item) {
          const path = pagePaths.get(`${item.page}\0${locale}`);
          if (!path) {
            problems.push({
              path: at('labels', locale),
              message: `The page "${item.page}" has no published "${locale}" translation.`
            });
            continue;
          }
          href = path;
        } else {
          href = item.href;
        }
        navigation.push({
          id: navigationId(area, locale, key),
          translationGroupId:
            area === 'primary' ? `nav-${key}` : `nav-${area}-${key}`,
          locale,
          area,
          label,
          href,
          ...('href' in item && /^https:/.test(item.href)
            ? { external: true }
            : {}),
          order: index
        });
      }
    });
  }

  const navigationIds = new Set<string>();
  for (const item of navigation) {
    if (navigationIds.has(item.id)) {
      problems.push({
        path: formatPath('navigation.json', ['areas', item.area]),
        message: `Two items derive the same id "${item.id}"; rename one key.`
      });
    }
    navigationIds.add(item.id);
  }

  const settings: Record<string, Record<string, unknown>> = {};
  for (const [locale, payload] of Object.entries(settingsFile.locales)) {
    if (!locales.has(locale)) {
      problems.push({
        path: formatPath('settings.json', ['locales', locale]),
        message: `The site defines no locale "${locale}".`
      });
      continue;
    }
    settings[locale] = payload;
  }

  // Compared as the site routes and the database matches them.
  const fold = siteAddressKey;
  const livePaths = new Set([...pagePaths.values()].map(fold));
  const redirectSources = new Set<string>();
  // Each edge needs an id: the loop check skips edges whose id matches.
  const redirectEdges: {
    id: string;
    fromPath: string;
    toPath: string;
    active: true;
  }[] = [];
  const redirects = redirectsFile.redirects.map((redirect, index) => {
    const at = (...path: PropertyKey[]) =>
      formatPath('redirects.json', ['redirects', index, ...path]);
    const from = fold(redirect.from);
    if (livePaths.has(from)) {
      problems.push({
        path: at('from'),
        message: `"${redirect.from}" is a live page address.`
      });
    }
    if (from === fold(redirect.to)) {
      problems.push({
        path: at('to'),
        message: 'A redirect points somewhere else.'
      });
    } else if (redirectSources.has(from)) {
      problems.push({
        path: at('from'),
        message: `"${redirect.from}" is redirected twice.`
      });
    } else {
      const edge = {
        id: String(index),
        fromPath: from,
        toPath: fold(redirect.to),
        active: true as const
      };
      if (createsRedirectLoop(redirectEdges, edge)) {
        problems.push({
          path: at('to'),
          message: 'These redirects lead back to where they start.'
        });
      }
      redirectEdges.push(edge);
    }
    redirectSources.add(from);
    return {
      from: redirect.from,
      to: redirect.to,
      status: redirect.status ?? 301
    };
  });

  if (problems.length) throw new SiteContentError(problems);
  return {
    pages,
    navigation,
    settings,
    redirects,
    media: mediaFile.assets,
    pageMedia
  };
}

/** The lookups the content fallback provider needs. */
export function siteContentLookups(content: Pick<SiteContent, 'pages'>) {
  return {
    pageByKind: (locale: string, kind: string) => {
      const matches = content.pages.filter(
        (page) => page.locale === locale && page.kind === kind
      );
      return matches.find((page) => page.status === 'published') ?? matches[0];
    },
    pageBySlug: (locale: string, slug: string) =>
      content.pages.find((page) => page.locale === locale && page.slug === slug)
  };
}

/** JSON Schemas for editors, generated from the schemas above. */
export function siteContentJsonSchemas() {
  const generate = (schema: z.ZodType) =>
    z.toJSONSchema(schema, { target: 'draft-2020-12', io: 'input' });
  return {
    'site-pages.schema.json': generate(sitePagesFileSchema),
    'site-navigation.schema.json': generate(siteNavigationFileSchema),
    'site-settings.schema.json': generate(siteSettingsFileSchema),
    'site-redirects.schema.json': generate(siteRedirectsFileSchema)
  } as const;
}
