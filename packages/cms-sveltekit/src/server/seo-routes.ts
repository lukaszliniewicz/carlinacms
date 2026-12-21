import type {
  SitemapEntry,
  ApplicationRuntime
} from '@carlinacms/core/application-runtime';
import type { PageContent, SiteLocale } from '@carlinacms/core/content-types';
import { getAllPages } from '@carlinacms/sveltekit/server/content/repository';
import {
  getSiteConfiguration,
  getSiteLocales
} from '@carlinacms/sveltekit/server/locale';
import { readSiteSeoSettings } from '@carlinacms/sveltekit/server/presentation-service';
import { getServerApplicationRuntime } from '@carlinacms/sveltekit/server/application-runtime';
import { absoluteUrl, localizedPath } from '@carlinacms/sveltekit/seo';
import { publicSiteOrigin } from '@carlinacms/sveltekit/server/public-origin';

const escapeXml = (value: string) =>
  value.replace(
    /[<>&'"]/g,
    (character) =>
      ({
        '<': '&lt;',
        '>': '&gt;',
        '&': '&amp;',
        "'": '&apos;',
        '"': '&quot;'
      })[character] ?? character
  );

type SitemapDocumentOptions = {
  pages: readonly PageContent[];
  locales: readonly Pick<SiteLocale, 'code'>[];
  primaryLocale: string;
  moduleEntries?: readonly SitemapEntry[];
  /**
   * Restrict the URLs emitted by this document while retaining all active
   * locale variants as hreflang alternates. Useful for split sitemaps.
   */
  includedLocales?: readonly string[];
  siteUrl: string;
};

const normalizedLastModified = (value?: string) => {
  if (!value) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp)
    ? new Date(timestamp).toISOString()
    : undefined;
};

export function buildSitemapXml({
  pages,
  locales,
  primaryLocale,
  moduleEntries = [],
  includedLocales,
  siteUrl
}: SitemapDocumentOptions) {
  const localeOrder = new Map(
    locales.map((locale, index) => [locale.code, index])
  );
  const activeLocales = new Set(localeOrder.keys());
  const emittedLocales = includedLocales
    ? new Set(includedLocales.filter((locale) => activeLocales.has(locale)))
    : activeLocales;
  const visible = pages
    .filter(
      (page) => activeLocales.has(page.locale) && !page.seo.excludeFromSearch
    )
    .sort((left, right) =>
      localizedPath(left).localeCompare(localizedPath(right))
    );
  const variantsByGroup = new Map<string, PageContent[]>();
  for (const page of visible) {
    const variants = variantsByGroup.get(page.pageGroupId) ?? [];
    variants.push(page);
    variantsByGroup.set(page.pageGroupId, variants);
  }
  for (const variants of variantsByGroup.values()) {
    variants.sort(
      (left, right) =>
        (localeOrder.get(left.locale) ?? Number.MAX_SAFE_INTEGER) -
          (localeOrder.get(right.locale) ?? Number.MAX_SAFE_INTEGER) ||
        localizedPath(left).localeCompare(localizedPath(right))
    );
  }

  const entries = new Map<string, SitemapEntry>();
  for (const page of visible) {
    if (!emittedLocales.has(page.locale)) continue;
    const variants = variantsByGroup.get(page.pageGroupId) ?? [page];
    entries.set(absoluteUrl(localizedPath(page), siteUrl), {
      location: localizedPath(page),
      lastModified: page.publishedAt ?? page.updatedAt,
      alternates: variants.map((variant) => ({
        locale: variant.locale,
        location: localizedPath(variant)
      }))
    });
  }

  for (const entry of moduleEntries) {
    const absoluteLocation = absoluteUrl(entry.location, siteUrl);
    const matchingLocale =
      entry.alternates?.find(
        (alternate) =>
          absoluteUrl(alternate.location, siteUrl) === absoluteLocation
      )?.locale ??
      locales.find(
        (locale) =>
          entry.location === `/${locale.code}` ||
          entry.location.startsWith(`/${locale.code}/`)
      )?.code;
    if (matchingLocale && !activeLocales.has(matchingLocale)) {
      continue;
    }
    if (
      includedLocales &&
      (!matchingLocale || !emittedLocales.has(matchingLocale))
    ) {
      continue;
    }
    entries.set(absoluteLocation, entry);
  }

  if (entries.size > 50_000) {
    throw new Error(
      'A sitemap may contain at most 50,000 URLs. Mount a sitemap index before publishing this many entries.'
    );
  }

  const urls = [...entries.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([location, entry]) => {
      const alternates = (entry.alternates ?? [])
        .filter((alternate) => activeLocales.has(alternate.locale))
        .filter(
          (alternate, index, values) =>
            values.findIndex(
              (candidate) => candidate.locale === alternate.locale
            ) === index
        )
        .sort(
          (left, right) =>
            (localeOrder.get(left.locale) ?? Number.MAX_SAFE_INTEGER) -
              (localeOrder.get(right.locale) ?? Number.MAX_SAFE_INTEGER) ||
            left.location.localeCompare(right.location)
        );
      const alternateLinks = alternates.map(
        (alternate) =>
          `<xhtml:link rel="alternate" hreflang="${escapeXml(alternate.locale)}" href="${escapeXml(absoluteUrl(alternate.location, siteUrl))}"/>`
      );
      const defaultLocation =
        alternates.find((alternate) => alternate.locale === primaryLocale)
          ?.location ?? alternates[0]?.location;
      if (defaultLocation) {
        alternateLinks.push(
          `<xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(absoluteUrl(defaultLocation, siteUrl))}"/>`
        );
      }
      const lastModified = normalizedLastModified(entry.lastModified);
      return (
        `<url><loc>${escapeXml(location)}</loc>` +
        alternateLinks.join('') +
        (lastModified ? `<lastmod>${escapeXml(lastModified)}</lastmod>` : '') +
        '</url>'
      );
    });
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" ' +
    'xmlns:xhtml="http://www.w3.org/1999/xhtml">' +
    urls.join('') +
    '</urlset>';
  if (new TextEncoder().encode(xml).byteLength > 52_428_800) {
    throw new Error(
      'An uncompressed sitemap may be at most 50 MB. Mount a sitemap index before publishing this much XML.'
    );
  }
  return xml;
}

export async function handleRobotsTxt(siteUrl?: string) {
  const seo = await readSiteSeoSettings();
  const indexingEnabled =
    process.env.STAGING_NOINDEX !== 'true' &&
    (!seo.ok ||
      (
        seo.data.payload as {
          indexingEnabled?: boolean;
        }
      ).indexingEnabled !== false);
  const body = indexingEnabled
    ? 'User-agent: *\n' +
      'Allow: /\n' +
      'Disallow: /admin/\n' +
      `Sitemap: ${absoluteUrl('/sitemap.xml', publicSiteOrigin(siteUrl))}\n`
    : 'User-agent: *\nDisallow: /\n';
  return new Response(body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': indexingEnabled
        ? 'public, max-age=300'
        : 'private, no-store',
      ...(indexingEnabled ? {} : { 'X-Robots-Tag': 'noindex, nofollow' })
    }
  });
}

export async function handleSitemapXml(
  runtime: ApplicationRuntime = getServerApplicationRuntime(),
  options: {
    /** The site's canonical origin, for the sitemap's absolute URLs. */
    siteUrl?: string;
  } = {}
) {
  const [configuration, locales, seo] = await Promise.all([
    getSiteConfiguration(),
    getSiteLocales(),
    readSiteSeoSettings()
  ]);
  const indexingEnabled =
    process.env.STAGING_NOINDEX !== 'true' &&
    (seo.ok
      ? (
          seo.data.payload as {
            indexingEnabled?: boolean;
          }
        ).indexingEnabled !== false
      : true);
  const [pages, moduleEntries] = indexingEnabled
    ? await Promise.all([
        getAllPages().then((rawPages) => runtime.decoratePages(rawPages)),
        runtime.sitemapEntries()
      ])
    : [[], []];
  const xml = buildSitemapXml({
    pages,
    locales,
    primaryLocale: configuration.primaryLocale,
    moduleEntries: indexingEnabled ? moduleEntries : [],
    siteUrl: publicSiteOrigin(options.siteUrl)
  });
  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': indexingEnabled
        ? 'public, max-age=900'
        : 'private, no-store',
      ...(indexingEnabled ? {} : { 'X-Robots-Tag': 'noindex, nofollow' })
    }
  });
}
