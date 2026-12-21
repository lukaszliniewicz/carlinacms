<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/kit-compat';
  import { useInterfaceText } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { newsEditorText } from './news-editor.text';

  const t = useInterfaceText(newsEditorText);

  const { href }: { href: `/${string}` } = $props();
</script>

<a class="article-read-more" href={cmsPath(href)}>
  {t('editArticle')}<span aria-hidden="true">&nbsp;→</span>
</a>

<style>
  .article-read-more {
    display: inline-block;
    margin-top: 0.75rem;
    font-weight: 800;
  }
</style>
