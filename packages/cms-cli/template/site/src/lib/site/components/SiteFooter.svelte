<script lang="ts">
  import { resolve } from '$app/paths';
  const {
    locale,
    settings
  }: {
    locale: string;
    settings: Record<string, unknown>;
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
  <a href={resolve('/admin/login')}>Editor</a>
</footer>
