import { DEFAULT_NEWS_SLUG, normalizeNewsSlug } from './paths';
import type { LegacyNewsConfigurationFields, NewsConfiguration } from './types';

export const defaultNewsConfiguration: NewsConfiguration = Object.freeze({
  enabled: true,
  slug: DEFAULT_NEWS_SLUG
});

export function readNewsConfiguration(
  value: Partial<LegacyNewsConfigurationFields> | null | undefined
): NewsConfiguration {
  return {
    enabled:
      typeof value?.newsEnabled === 'boolean'
        ? value.newsEnabled
        : defaultNewsConfiguration.enabled,
    slug: normalizeNewsSlug(value?.newsSlug ?? defaultNewsConfiguration.slug)
  };
}

export function legacyNewsConfigurationFields(
  configuration: NewsConfiguration
): LegacyNewsConfigurationFields {
  return {
    newsEnabled: configuration.enabled,
    newsSlug: normalizeNewsSlug(configuration.slug)
  };
}

export function withLegacyNewsConfiguration<T extends object>(
  configuration: T,
  news: NewsConfiguration
): T & LegacyNewsConfigurationFields {
  return { ...configuration, ...legacyNewsConfigurationFields(news) };
}
