<script lang="ts">
  import { resolve } from '$app/paths';
  import { cmsPath } from '@carlinacms/sveltekit/kit-compat';
  import type {
    CorePageContent,
    NavItem,
    SiteLocale
  } from '@carlinacms/core/content-types';
  import { localizedPath } from '@carlinacms/sveltekit/seo';
  import ThemeToggle from '@carlinacms/sveltekit/components/ThemeToggle.svelte';
  import {
    fallbackLocaleMessages,
    themeToggleLabels,
    type LocaleMessages
  } from '@carlinacms/sveltekit/i18n/messages';
  import { rememberLocale } from '#lib/site/locale-cookie.ts';

  const {
    locale,
    navigation,
    variants = [],
    locales = [],
    currentPath,
    brand,
    themeStorageKey,
    messages = fallbackLocaleMessages(locale)
  }: {
    locale: string;
    /** The page's interface messages, which label the header's controls. */
    messages?: LocaleMessages;
    navigation: NavItem[];
    variants?: CorePageContent<string>[];
    locales?: Pick<SiteLocale, 'code' | 'status'>[];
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
  // The translation of this page, else the home page of another active
  // language; a site with one language has no switcher.
  const alternateLocale = $derived(
    alternate?.locale ??
      locales.find(
        (candidate) =>
          candidate.code !== locale && candidate.status === 'active'
      )?.code
  );
  const alternatePath = $derived(
    alternate ? localizedPath(alternate) : `/${alternateLocale}`
  );
</script>

<header class="site-header">
  <a
    class="wordmark"
    href={resolve('/[locale]', { locale })}
    aria-label={`${brand?.name ?? '__SITE_NAME__'}, ${messages.home}`}
  >
    {#if brand?.logo}
      <img
        src={brand.logo.path}
        alt={brand.logo.decorative ? '' : (brand.logo.alt ?? '')}
        width={brand.logo.width}
        height={brand.logo.height}
      />
    {/if}
    <span>{brand?.name ?? '__SITE_NAME__'}</span>
  </a>
  <div class="header-actions">
    <nav class="primary-nav" aria-label={messages.primaryNavigation}>
      {#each primary as item (item.id)}
        <!-- eslint-disable svelte/no-navigation-without-resolve -- Internal paths use resolve; external and fragment navigation retains its destination. -->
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
    {#if alternateLocale}
      <a
        class="language-link"
        href={cmsPath(alternatePath)}
        hreflang={alternateLocale}
        lang={alternateLocale}
        onclick={() => alternateLocale && rememberLocale(alternateLocale)}
      >
        {alternateLocale.toUpperCase()}
      </a>
    {/if}
  </div>
</header>
