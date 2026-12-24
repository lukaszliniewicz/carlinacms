<script lang="ts">
  import type { NavItem } from '@carlinacms/core/content-types';
  import { cmsPath } from '@carlinacms/sveltekit/paths';
  import {
    fallbackLocaleMessages,
    type LocaleMessages
  } from '@carlinacms/sveltekit/i18n/messages';

  const {
    locale,
    navigation = [],
    settings,
    messages = fallbackLocaleMessages(locale),
    editorLink = true
  }: {
    locale: string;
    navigation?: NavItem[];
    settings: Record<string, unknown>;
    messages?: LocaleMessages;
    /** A static site has no editor to sign in to. */
    editorLink?: boolean;
  } = $props();

  const links = $derived(navigation.filter((item) => item.area === 'footer'));
</script>

<footer class="site-footer">
  <p>{String(settings.footerText ?? '')}</p>
  {#if links.length || editorLink}
    <nav class="footer-nav" aria-label={messages.footerNavigation}>
      {#each links as item (item.id)}
        <!-- eslint-disable svelte/no-navigation-without-resolve -- Internal paths use resolve; external and fragment navigation retains its destination. -->
        <a
          href={item.href.startsWith('/') && !item.href.startsWith('//')
            ? cmsPath(item.href)
            : item.href}
        >
          {item.label}
        </a>
        <!-- eslint-enable svelte/no-navigation-without-resolve -->
      {/each}
      {#if editorLink}
        <a href={cmsPath('/admin/login')}>Editor</a>
      {/if}
    </nav>
  {/if}
</footer>
