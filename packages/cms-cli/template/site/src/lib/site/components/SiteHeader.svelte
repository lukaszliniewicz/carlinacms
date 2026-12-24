<script lang="ts">
  import { resolve } from '$app/paths';
  import { cmsPath } from '@carlinacms/sveltekit/paths';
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
  import type { HeaderBrand } from '../brand';

  const {
    locale,
    navigation,
    variants = [],
    locales = [],
    homeLocales = [],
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
    locales?: Pick<SiteLocale, 'code' | 'nativeName' | 'status'>[];
    /** The languages with a published home page. */
    homeLocales?: string[];
    currentPath: string;
    themeStorageKey?: string;
    brand: HeaderBrand;
  } = $props();

  const primary = $derived(
    navigation.filter((item) => item.area === 'primary')
  );
  // The translation of this page in each other active language, else that
  // language's home page. A language with neither has nothing to open yet.
  const languages = $derived(
    locales
      .filter(
        (candidate) =>
          candidate.code !== locale && candidate.status === 'active'
      )
      .flatMap(({ code, nativeName }) => {
        const variant = variants.find((page) => page.locale === code);
        if (!variant && !homeLocales.includes(code)) return [];
        return [
          {
            code,
            nativeName,
            path: variant ? localizedPath(variant) : `/${code}`
          }
        ];
      })
  );
</script>

<header class="site-header">
  <a
    class="wordmark"
    href={resolve('/[locale]', { locale })}
    aria-label={`${brand.name}, ${messages.home}`}
  >
    {#if brand.logo}
      <img
        src={brand.logo.path}
        alt={brand.logo.alt}
        width={brand.logo.width}
        height={brand.logo.height}
      />
    {/if}
    <span>{brand.name}</span>
  </a>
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
  <div class="header-tools">
    {#each languages as language (language.code)}
      <a
        href={cmsPath(language.path)}
        hreflang={language.code}
        lang={language.code}
        onclick={() => rememberLocale(language.code)}
      >
        {language.nativeName}
      </a>
    {/each}
    {#if themeStorageKey}
      <ThemeToggle
        storageKey={themeStorageKey}
        labels={themeToggleLabels(messages)}
      />
    {/if}
  </div>
</header>
