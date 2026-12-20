<script lang="ts">
  import { resolve } from '$app/paths';
  import type { NavItem } from '@carlinacms/core/content-types';

  const {
    locale,
    navigation,
    settings
  }: {
    locale: string;
    navigation: NavItem[];
    settings: Record<string, unknown>;
  } = $props();

  const footer = $derived(navigation.filter((item) => item.area === 'footer'));
</script>

<footer class="site-footer">
  <div>
    <a class="wordmark" href={resolve(`/${locale}` as `/${string}`)}>
      <img src="/mark.svg" alt="" width="128" height="128" />
      <span>Northstar</span>
    </a>
    <p>{String(settings.footerText ?? '')}</p>
  </div>
  <nav class="footer-nav" aria-label="Footer navigation">
    {#each footer as item (item.id)}
      <!-- eslint-disable svelte/no-navigation-without-resolve -- Internal destinations use resolve(); configured external destinations are preserved. -->
      <a
        href={item.href.startsWith('/') && !item.href.startsWith('//')
          ? resolve(item.href as `/${string}`)
          : item.href}
      >
        {item.label}
      </a>
      <!-- eslint-enable svelte/no-navigation-without-resolve -->
    {/each}
    <a href={resolve('/admin/login')}>Editor</a>
  </nav>
</footer>
