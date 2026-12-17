<script lang="ts">
  import { resolve } from '$app/paths';
  const {
    locale,
    settings,
    editorLink = true
  }: {
    locale: string;
    settings: Record<string, unknown>;
    /** A static site has no editor to sign in to. */
    editorLink?: boolean;
  } = $props();
</script>

<footer class="site-footer">
  <div>
    <a class="wordmark" href={resolve(`/${locale}` as `/${string}`)}>
      <img src="/mark.svg" alt="" width="48" height="48" />
      <span>__SITE_NAME__</span>
    </a>
    <p>{String(settings.footerText ?? '')}</p>
  </div>
  {#if editorLink}
    <a href={resolve('/admin/login')}>Editor</a>
  {/if}
</footer>
