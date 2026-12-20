<script lang="ts">
  import {
    currentInterfaceLanguage,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { localizeSiteLabels } from '@carlinacms/sveltekit/i18n/site-labels';
  import PageEditor from './PageEditor.svelte';
  import { pageEditorText } from './page-editor.text';
  import { pagesText } from './pages.text';

  const t = useInterfaceText(pagesText);
  const pageEditor = useInterfaceText(pageEditorText);

  const { data, form }: { data: any; form: any } = $props();
  const title = $derived(
    data.siteName
      ? t('editorTitle', { title: data.page.h1, site: data.siteName })
      : pageEditor('editTitle', { title: data.page.h1 })
  );
</script>

<svelte:head>
  <title>{title}</title>
</svelte:head>

<!-- A new address is a new editor: its form posts to the new route. -->
{#key `${data.page.id}:${data.page.slug}`}
  <PageEditor
    page={data.page}
    source={data.source}
    translationTarget={data.translationTarget}
    alternates={data.variants.filter(
      (variant: { id: string }) => variant.id !== data.page.id
    )}
    locales={data.locales}
    primaryLocale={data.primaryLocale}
    translationReviewPolicy={data.translationReviewPolicy}
    editableSurfaces={localizeSiteLabels(
      data.editableSurfaces,
      currentInterfaceLanguage()
    )}
    editorProfile={data.editorProfile}
    dataBlocks={localizeSiteLabels(data.dataBlocks, currentInterfaceLanguage())}
    form={form?.publishing ? undefined : form}
    publication={data.publication}
    publicationForm={form?.publishing ? form : undefined}
    moved={data.moved}
    isAdmin={data.isAdmin}
    canPublish={data.canPublish}
    dynamicBlock={data.dynamicBlock}
  />
{/key}
