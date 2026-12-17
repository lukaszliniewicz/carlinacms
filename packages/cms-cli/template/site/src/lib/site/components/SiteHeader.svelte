<script lang="ts">
  import { resolve } from '$app/paths';
  import type {
    CorePageContent,
    NavItem
  } from '@carlinacms/core/content-types';
  import { localizedPath } from '@carlinacms/sveltekit/seo';
  import ThemeToggle from '@carlinacms/sveltekit/components/ThemeToggle.svelte';
  import { rememberLocale } from '$lib/site/locale-cookie';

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
  const alternateLocale = $derived(locale === 'en' ? 'pl' : 'en');
  const alternatePath = $derived(
    alternate ? localizedPath(alternate) : `/${alternateLocale}`
  );
</script>

<header class="site-header">
  <a
    class="wordmark"
    href={resolve('/[locale]', { locale })}
    aria-label={`${brand?.name ?? '__SITE_NAME__'} home`}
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
    <nav class="primary-nav" aria-label="Primary navigation">
      {#each primary as item (item.id)}
        <!-- eslint-disable svelte/no-navigation-without-resolve -- Internal paths use resolve; external and fragment navigation retains its destination. -->
        <a
          href={item.href.startsWith('/') && !item.href.startsWith('//')
            ? resolve(item.href as `/${string}`)
            : item.href}
          aria-current={item.href === currentPath ? 'page' : undefined}
          >{item.label}</a
        >
        <!-- eslint-enable svelte/no-navigation-without-resolve -->
      {/each}
    </nav>
    {#if themeStorageKey}
      <ThemeToggle storageKey={themeStorageKey} />
    {/if}
    <a
      class="language-link"
      href={resolve(alternatePath as `/${string}`)}
      hreflang={alternateLocale}
      lang={alternateLocale}
      onclick={() => rememberLocale(alternateLocale)}
      >{alternateLocale.toUpperCase()}</a
    >
  </div>
</header>
