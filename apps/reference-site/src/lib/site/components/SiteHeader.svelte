<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/kit-compat';
  import type {
    CorePageContent,
    NavItem
  } from '@carlinacms/core/content-types';
  import { localizedPath } from '@carlinacms/sveltekit/seo';
  import ThemeToggle from '@carlinacms/sveltekit/components/ThemeToggle.svelte';
  import {
    fallbackLocaleMessages,
    themeToggleLabels,
    type LocaleMessages
  } from '@carlinacms/sveltekit/i18n/messages';

  const {
    locale,
    navigation,
    variants = [],
    currentPath,
    brand,
    themeStorageKey,
    messages = fallbackLocaleMessages(locale)
  }: {
    locale: string;
    messages?: LocaleMessages;
    navigation: NavItem[];
    variants?: CorePageContent<string>[];
    currentPath: string;
    themeStorageKey?: string;
    brand?: {
      name: string;
      logo?: {
        path: string;
        width: number;
        height: number;
        alt?: string;
        decorative?: boolean;
      };
    };
  } = $props();

  const primary = $derived(
    navigation.filter((item) => item.area === 'primary')
  );
  const alternate = $derived(
    variants.find((variant) => variant.locale !== locale)
  );
  const alternateLocale = $derived(
    alternate?.locale ?? (locale === 'en' ? 'de' : 'en')
  );
  const alternatePath = $derived(
    alternate ? localizedPath(alternate) : `/${alternateLocale}`
  );
</script>

<header class="site-header">
  <a
    class="wordmark"
    href={cmsPath(`/${locale}`)}
    aria-label={`${brand?.name ?? 'Northstar'}, ${messages.home}`}
  >
    {#if brand?.logo}
      <img
        src={brand.logo.path}
        alt={brand.logo.decorative ? '' : (brand.logo.alt ?? '')}
        width={brand.logo.width}
        height={brand.logo.height}
      />
    {/if}
    <span>{brand?.name ?? 'Northstar'}</span>
  </a>
  <div class="header-actions">
    <nav class="primary-nav" aria-label={messages.primaryNavigation}>
      {#each primary as item (item.id)}
        <!-- eslint-disable svelte/no-navigation-without-resolve -- Internal destinations use cmsPath(); configured external destinations are preserved. -->
        <a
          href={item.href.startsWith('/') && !item.href.startsWith('//')
            ? cmsPath(item.href)
            : item.href}
          aria-current={item.href === currentPath ? 'page' : undefined}
        >
          {item.label}
        </a>
        <!-- eslint-enable svelte/no-navigation-without-resolve -->
      {/each}
    </nav>
    {#if themeStorageKey}
      <ThemeToggle
        storageKey={themeStorageKey}
        labels={themeToggleLabels(messages)}
      />
    {/if}
    <nav class="language-nav" aria-label={messages.languageMenu}>
      <a
        href={cmsPath(alternatePath)}
        hreflang={alternateLocale}
        lang={alternateLocale}
      >
        {alternateLocale.toUpperCase()}
      </a>
    </nav>
  </div>
</header>
