<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/kit-compat';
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
    <a class="wordmark" href={cmsPath(`/${locale}`)}>
      <img src="/mark.svg" alt="" width="128" height="128" />
      <span>Northstar</span>
    </a>
    <p>{String(settings.footerText ?? '')}</p>
  </div>
  <nav class="footer-nav" aria-label="Footer navigation">
    {#each footer as item (item.id)}
      <!-- eslint-disable svelte/no-navigation-without-resolve -- Internal destinations use cmsPath(); configured external destinations are preserved. -->
      <a
        href={item.href.startsWith('/') && !item.href.startsWith('//')
          ? cmsPath(item.href)
          : item.href}
      >
        {item.label}
      </a>
      <!-- eslint-enable svelte/no-navigation-without-resolve -->
    {/each}
    <a href={cmsPath('/admin/login')}>Editor</a>
  </nav>
</footer>
