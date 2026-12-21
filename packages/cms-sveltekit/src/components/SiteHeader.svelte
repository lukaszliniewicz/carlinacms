<script lang="ts">
  import { cmsPath } from '../kit-compat';
  import { Languages, Menu, X } from '@lucide/svelte';
  import type {
    LocaleCode,
    NavItem,
    PageContent,
    SiteLocale
  } from '@carlinacms/core/content-types';
  import {
    fallbackLocaleMessages,
    interpolateMessage,
    themeToggleLabels,
    type LocaleMessages
  } from '@carlinacms/sveltekit/i18n/messages';
  import { headerLanguageMode } from '@carlinacms/sveltekit/i18n/variants';
  import ThemeToggle from './ThemeToggle.svelte';

  const {
    locale,
    navigation,
    alternates = [],
    locales = [],
    messages = fallbackLocaleMessages(locale),
    currentPath,
    user,
    editMode = false,
    brand,
    themeStorageKey
  }: {
    locale: LocaleCode;
    navigation: NavItem[];
    alternates?: PageContent[];
    locales?: SiteLocale[];
    messages?: LocaleMessages;
    currentPath: string;
    user?: unknown;
    editMode?: boolean;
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
  let open = $state(false);
  let trigger: HTMLButtonElement;
  const primary = $derived(
    navigation.filter((item) => item.area === 'primary')
  );
  const currentVariant = $derived({
    locale,
    slug: currentPath.replace(`/${locale}`, '').replace(/^\//, '')
  });
  const variants = $derived([currentVariant, ...alternates]);
  const languageMode = $derived(headerLanguageMode(variants.length));
  const localeByCode = $derived(
    new Map(locales.map((item) => [item.code, item]))
  );
  const localeName = (code: string) =>
    localeByCode.get(code)?.nativeName ?? code.toUpperCase();
  const variantHref = (variant: {
    locale: string;
    slug?: string;
    href?: string;
  }) => {
    const href =
      variant.href ??
      `/${variant.locale}${variant.slug ? `/${variant.slug}` : ''}`;
    return href.startsWith('/') && !href.startsWith('//')
      ? cmsPath(href as `/${string}`)
      : href;
  };
  const close = () => {
    open = false;
  };
  const onKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && open) {
      close();
      trigger?.focus();
    }
  };
</script>

<svelte:window onkeydown={onKeydown} />
<header class="site-header">
  <a
    class="site-brand"
    href={cmsPath(`/${locale}` as `/${string}`)}
    data-sveltekit-reload
    aria-label={brand?.logo
      ? messages.homeAria
      : `${brand?.name ?? 'Website'}, ${messages.home}`}
  >
    {#if brand?.logo}
      <img
        src={brand.logo.path}
        alt={brand.logo.decorative ? '' : (brand.logo.alt ?? '')}
        width={brand.logo.width}
        height={brand.logo.height}
      />
    {:else}
      <span>{brand?.name ?? 'Website'}</span>
    {/if}
  </a>
  <nav class="desktop-navigation" aria-label={messages.primaryNavigation}>
    <ul>
      <li>
        <a
          href={cmsPath(`/${locale}` as `/${string}`)}
          data-sveltekit-reload
          aria-current={currentPath === `/${locale}` ? 'page' : undefined}
        >
          {messages.home}
        </a>
      </li>
      {#each primary as item (item.id)}
        <li>
          <!-- eslint-disable svelte/no-navigation-without-resolve -- Internal destinations use cmsPath(); configured external destinations are preserved. -->
          <a
            href={item.href.startsWith('/') && !item.href.startsWith('//')
              ? cmsPath(item.href as `/${string}`)
              : item.href}
            data-sveltekit-reload={!item.external ? true : undefined}
            rel={item.external ? 'noopener noreferrer' : undefined}
            aria-current={!item.external && currentPath === item.href
              ? 'page'
              : undefined}
          >
            {item.label}
          </a>
          <!-- eslint-enable svelte/no-navigation-without-resolve -->
        </li>
      {/each}
    </ul>
  </nav>
  <div class="header-actions">
    {#if themeStorageKey}
      <ThemeToggle
        storageKey={themeStorageKey}
        labels={themeToggleLabels(messages)}
      />
    {/if}
    {#if languageMode !== 'menu'}
      <div class="language-switcher" aria-label={messages.language}>
        <span class="language-current" aria-current="page" lang={locale}>
          {localeName(locale)}
        </span>
        {#if alternates[0]}
          <!-- eslint-disable svelte/no-navigation-without-resolve -- variantHref resolves internal paths and preserves external destinations. -->
          <a
            href={variantHref(alternates[0])}
            data-sveltekit-reload
            hreflang={alternates[0].locale}
            lang={alternates[0].locale}
            aria-label={interpolateMessage(messages.switchTo, {
              language: localeName(alternates[0].locale)
            })}
          >
            {localeName(alternates[0].locale)}
          </a>
          <!-- eslint-enable svelte/no-navigation-without-resolve -->
        {/if}
      </div>
    {:else}
      <details class="header-language-menu">
        <summary aria-label={messages.languageMenu}>
          <Languages aria-hidden="true" /><span>{locale.toUpperCase()}</span>
        </summary>
        <div class="header-language-list">
          {#each variants as variant (variant.locale)}
            {#if variant.locale === locale}
              <span aria-current="page" lang={variant.locale}>
                <strong>{localeName(variant.locale)}</strong><small>
                  {messages.current}
                </small>
              </span>
            {:else}
              <!-- eslint-disable svelte/no-navigation-without-resolve -- variantHref resolves internal paths and preserves external destinations. -->
              <a
                href={variantHref(variant)}
                data-sveltekit-reload
                hreflang={variant.locale}
                lang={variant.locale}
                aria-label={interpolateMessage(messages.switchTo, {
                  language: localeName(variant.locale)
                })}
              >
                <strong>{localeName(variant.locale)}</strong><small>
                  {variant.locale.toUpperCase()}
                </small>
              </a>
              <!-- eslint-enable svelte/no-navigation-without-resolve -->
            {/if}
          {/each}
        </div>
      </details>
    {/if}
    {#if user}<a
        class="editor-link"
        href={cmsPath(
          (editMode
            ? `${currentPath}?edit=0`
            : `${currentPath}?edit=1`) as `/${string}`
        )}
      >
        {editMode ? 'Exit editing' : 'Edit page'}
      </a>{/if}
    <button
      class="mobile-nav-trigger"
      bind:this={trigger}
      type="button"
      aria-expanded={open}
      aria-controls="site-mobile-navigation"
      onclick={() => (open = !open)}
    >
      <span>{messages.menu}</span>
      {#if open}<X aria-hidden="true" size={22} />{:else}<Menu
          aria-hidden="true"
          size={22}
        />{/if}
    </button>
  </div>
</header>
<nav
  id="site-mobile-navigation"
  class="mobile-navigation"
  aria-label={messages.mobileNavigation}
  hidden={!open}
>
  <ul>
    <li>
      <a
        href={cmsPath(`/${locale}` as `/${string}`)}
        data-sveltekit-reload
        aria-current={currentPath === `/${locale}` ? 'page' : undefined}
        onclick={close}
      >
        {messages.home}
      </a>
    </li>
    {#each primary as item (item.id)}
      <li>
        <!-- eslint-disable svelte/no-navigation-without-resolve -- Internal destinations use cmsPath(); configured external destinations are preserved. -->
        <a
          href={item.href.startsWith('/') && !item.href.startsWith('//')
            ? cmsPath(item.href as `/${string}`)
            : item.href}
          data-sveltekit-reload={!item.external ? true : undefined}
          rel={item.external ? 'noopener noreferrer' : undefined}
          aria-current={!item.external && currentPath === item.href
            ? 'page'
            : undefined}
          onclick={close}
        >
          {item.label}
        </a>
        <!-- eslint-enable svelte/no-navigation-without-resolve -->
      </li>
    {/each}
    {#if user}<li>
        <a
          class="mobile-editor-link"
          href={cmsPath(
            (editMode
              ? `${currentPath}?edit=0`
              : `${currentPath}?edit=1`) as `/${string}`
          )}
          onclick={close}
        >
          {editMode ? 'Exit editing' : 'Edit page'}
        </a>
      </li>{/if}
  </ul>
</nav>
