import type {
  LocaleCode,
  PageContent,
  SiteLocale
} from '@carlinacms/core/content-types';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { ResolvedBrandProfile } from '@carlinacms/core/brand';
import {
  applySiteTitleTemplate,
  type SiteSeoPayload
} from '@carlinacms/core/site-seo';

export const localizedPath = (page: PageContent) =>
  page.href ?? `/${page.locale}${page.slug ? `/${page.slug}` : ''}`;

/**
 * An absolute URL on the site. `siteUrl` is the site's canonical origin, from
 * its own configuration.
 */
export function absoluteUrl(path: string, siteUrl: string) {
  return new URL(path, siteUrl).toString();
}

export function serializeJsonLd(value: unknown) {
  const json = JSON.stringify(value) ?? 'null';
  return json
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

export function resolveSeo(
  page: PageContent,
  alternateInput: PageContent | PageContent[],
  options: {
    site: Pick<SiteDefinition, 'organization'>;
    primaryLocale: LocaleCode;
    defaultSocialImage?: string;
    brand?: ResolvedBrandProfile;
    siteSeo?: SiteSeoPayload;
    siteUrl: string;
  }
) {
  const alternates = Array.isArray(alternateInput)
    ? alternateInput
    : [alternateInput];
  const variants = [
    page,
    ...alternates.filter((alternate) => alternate.id !== page.id)
  ];
  const defaults =
    options.siteSeo?.localizations[page.locale] ??
    options.siteSeo?.localizations[options.primaryLocale];
  const pageTitle = page.seo.title || page.h1;
  const title = defaults
    ? applySiteTitleTemplate(
        defaults.titleTemplate,
        pageTitle,
        defaults.siteName
      )
    : pageTitle;
  const description =
    page.seo.description || defaults?.defaultDescription || page.introduction;
  const socialTitle =
    page.seo.socialTitle || defaults?.defaultSocialTitle || title;
  const socialDescription =
    page.seo.socialDescription ||
    defaults?.defaultSocialDescription ||
    description;
  const brandSocial = options.brand?.media?.['default-social-image'];
  const publicLogo = options.brand?.media?.['public-logo'];
  const socialImage =
    page.seo.socialImage ||
    page.hero ||
    brandSocial?.path ||
    options.defaultSocialImage ||
    publicLogo?.path ||
    options.site.organization.logo.path;
  const socialImageAlt = page.seo.socialImage
    ? page.seo.socialImageAlt || page.h1
    : page.hero
      ? page.heroAlt || page.h1
      : brandSocial
        ? brandSocial.alt || page.h1
        : publicLogo
          ? publicLogo.alt || page.h1
          : page.h1;
  const canonical = absoluteUrl(localizedPath(page), options.siteUrl);
  return {
    title,
    description,
    socialTitle,
    socialDescription,
    socialImage: absoluteUrl(socialImage, options.siteUrl),
    socialImageAlt,
    canonical,
    alternates: variants.map((variant) => ({
      locale: variant.locale,
      url: absoluteUrl(localizedPath(variant), options.siteUrl)
    })),
    // Compatibility for integrations still reading the old singular shape.
    alternate: alternates[0]
      ? {
          locale: alternates[0].locale,
          url: absoluteUrl(localizedPath(alternates[0]), options.siteUrl)
        }
      : undefined,
    xDefault: variants.find(
      (variant) => variant.locale === options.primaryLocale
    )
      ? absoluteUrl(
          localizedPath(
            variants.find(
              (variant) => variant.locale === options.primaryLocale
            )!
          ),
          options.siteUrl
        )
      : undefined,
    noindex:
      page.seo.excludeFromSearch || options.siteSeo?.indexingEnabled === false
  };
}

export function structuredData(
  page: PageContent,
  locale: LocaleCode,
  organizationDetails: {
    name?: string;
    siteName?: string;
    street?: string;
    postalCode?: string;
    city?: string;
    phone?: string;
    email?: string;
  },
  options: {
    site: Pick<SiteDefinition, 'name' | 'organization'>;
    locales?: readonly SiteLocale[];
    brand?: ResolvedBrandProfile;
    siteSeo?: SiteSeoPayload;
    siteUrl: string;
  }
) {
  const locales = options.locales ?? [];
  const { site: siteDefinition } = options;
  const site = options.siteUrl;
  const canonical = absoluteUrl(localizedPath(page), site);
  const organizationName =
    organizationDetails.siteName ||
    options.brand?.organization.name ||
    organizationDetails.name ||
    siteDefinition.organization.name;
  const resolvedLogo =
    options.brand?.media?.['organization-logo'] ??
    options.brand?.media?.['public-logo'];
  const seoDefaults = options.siteSeo?.localizations[locale];
  const organization = {
    '@type': 'Organization',
    '@id': absoluteUrl('/#organization', site),
    name: organizationName,
    url: absoluteUrl(`/${locale}`, site),
    logo: {
      '@type': 'ImageObject',
      url: absoluteUrl(
        resolvedLogo?.path ?? siteDefinition.organization.logo.path,
        site
      ),
      width: resolvedLogo?.width ?? siteDefinition.organization.logo.width,
      height: resolvedLogo?.height ?? siteDefinition.organization.logo.height
    },
    email: organizationDetails.email,
    telephone: organizationDetails.phone,
    address: {
      '@type': 'PostalAddress',
      streetAddress: organizationDetails.street,
      postalCode: organizationDetails.postalCode,
      addressLocality: organizationDetails.city,
      addressCountry:
        options.brand?.organization.countryCode ??
        siteDefinition.organization.countryCode
    },
    contactPoint: {
      '@type': 'ContactPoint',
      contactType:
        options.brand?.organization.contactType ??
        siteDefinition.organization.contactType,
      telephone: organizationDetails.phone,
      email: organizationDetails.email,
      availableLanguage: locales.length
        ? locales.map((item) => item.englishName)
        : [locale]
    }
  };
  const graph: Record<string, unknown>[] = [
    organization,
    {
      '@type': 'WebSite',
      '@id': absoluteUrl('/#website', site),
      url: absoluteUrl(`/${locale}`, site),
      name: seoDefaults?.siteName ?? organization.name,
      inLanguage: locale,
      publisher: { '@id': organization['@id'] }
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: (page.kind === 'home'
        ? [{ name: page.h1, path: localizedPath(page) }]
        : [
            { name: organizationName, path: `/${locale}` },
            ...(page.seo.breadcrumbs ?? [
              { name: page.h1, path: localizedPath(page) }
            ])
          ]
      ).map((item, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: item.name,
        item: absoluteUrl(item.path, site)
      }))
    }
  ];
  const extension = page.seo.structuredData;
  if (extension) {
    graph.push({
      '@type': extension.type,
      '@id': `${canonical}#${extension.idSuffix}`,
      url: canonical,
      [extension.nameProperty ?? 'name']: page.h1,
      description: page.introduction,
      inLanguage: locale,
      datePublished: extension.datePublished,
      dateModified: extension.dateModified,
      author: extension.author
        ? {
            '@type': 'Person',
            name: extension.author.name,
            url: extension.author.url
              ? absoluteUrl(extension.author.url, site)
              : undefined,
            image: extension.author.image
              ? absoluteUrl(extension.author.image, site)
              : undefined,
            description: extension.author.description
          }
        : extension.authorName
          ? { '@type': 'Person', name: extension.authorName }
          : extension.publisherOrganization
            ? { '@id': organization['@id'] }
            : undefined,
      publisher: extension.publisherOrganization
        ? { '@id': organization['@id'] }
        : undefined,
      about: extension.aboutOrganization
        ? { '@id': organization['@id'] }
        : undefined,
      image: extension.image ? absoluteUrl(extension.image, site) : undefined,
      isPartOf: extension.isPartOfWebsite
        ? { '@id': absoluteUrl('/#website', site) }
        : undefined,
      primaryImageOfPage:
        extension.primaryImageOfPage && page.hero
          ? {
              '@type': 'ImageObject',
              url: absoluteUrl(page.hero, site),
              caption: page.heroAlt
            }
          : undefined,
      mainEntityOfPage: extension.mainEntityOfPage ? canonical : undefined
    });
  }
  return { '@context': 'https://schema.org', '@graph': graph };
}

export interface SeoPresentationOptions {
  readonly site: Pick<SiteDefinition, 'name' | 'organization'>;
  readonly primaryLocale: LocaleCode;
  readonly defaultSocialImage?: string;
  readonly organization?: {
    name?: string;
    siteName?: string;
    street?: string;
    postalCode?: string;
    city?: string;
    phone?: string;
    email?: string;
  };
  readonly locales?: readonly SiteLocale[];
  readonly brand?: ResolvedBrandProfile;
  readonly siteSeo?: SiteSeoPayload;
  readonly siteUrl: string;
}

/**
 * The authoritative public/preview SEO projection. Consumers select the
 * page revision before calling this function; metadata and structured data
 * are then resolved through the same presentation inputs.
 */
export function resolveSeoPresentation(
  page: PageContent,
  alternates: PageContent | PageContent[],
  options: SeoPresentationOptions
) {
  return {
    metadata: resolveSeo(page, alternates, {
      site: options.site,
      primaryLocale: options.primaryLocale,
      defaultSocialImage: options.defaultSocialImage,
      brand: options.brand,
      siteSeo: options.siteSeo,
      siteUrl: options.siteUrl
    }),
    structuredData: structuredData(
      page,
      page.locale,
      options.organization ?? {},
      {
        site: options.site,
        locales: options.locales,
        brand: options.brand,
        siteSeo: options.siteSeo,
        siteUrl: options.siteUrl
      }
    )
  };
}
