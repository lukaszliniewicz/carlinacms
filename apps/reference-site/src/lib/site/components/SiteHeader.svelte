<script lang="ts">
  import { resolve } from '$app/paths';
  import type {
    CorePageContent,
    NavItem
  } from '@carlinacms/core/content-types';
  import { localizedPath } from '@carlinacms/sveltekit/seo';
  import ThemeToggle from '@carlinacms/sveltekit/components/ThemeToggle.svelte';

  const {
    locale,
    navigation,
    variants = [],
    currentPath,
    brand,
    themeStorageKey
  }: {
    locale: string;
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
    href={resolve(`/${locale}` as `/${string}`)}
    aria-label={`${brand?.name ?? 'Northstar'} home`}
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
    <nav class="primary-nav" aria-label="Primary navigation">
      {#each primary as item (item.id)}
        <!-- eslint-disable svelte/no-navigation-without-resolve -- Internal destinations use resolve(); configured external destinations are preserved. -->
        <a
          href={item.href.startsWith('/') && !item.href.startsWith('//')
            ? resolve(item.href as `/${string}`)
            : item.href}
          aria-current={item.href === currentPath ? 'page' : undefined}
        >
          {item.label}
        </a>
        <!-- eslint-enable svelte/no-navigation-without-resolve -->
      {/each}
    </nav>
    {#if themeStorageKey}
      <ThemeToggle storageKey={themeStorageKey} />
    {/if}
    <nav class="language-nav" aria-label="Choose language">
      <a
        href={resolve(alternatePath as `/${string}`)}
        hreflang={alternateLocale}
        lang={alternateLocale}
      >
        {alternateLocale.toUpperCase()}
      </a>
    </nav>
  </div>
</header>
