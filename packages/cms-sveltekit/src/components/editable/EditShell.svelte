<script lang="ts" module>
  import type {
    CoreSiteSettings,
    NavItem,
    PageContent,
    SiteLocale,
    TranslationReviewPolicy
  } from '@carlinacms/core/content-types';
  import type { BlockDefinition } from '@carlinacms/core/cms-registry';
  import type { EditableSurfaceDefinition } from '@carlinacms/core/editable-surfaces';
  import type { ResolvedPageEditorProfile } from '@carlinacms/core/page-editor-profile';
  import type { LocaleMessages } from '@carlinacms/sveltekit/i18n/messages';

  /** What a site's page load returns in edit mode. */
  export interface EditShellData {
    page: PageContent;
    alternate?: PageContent;
    alternates?: PageContent[];
    locales?: SiteLocale[];
    locale: string;
    primaryLocale?: string;
    translationReviewPolicy?: TranslationReviewPolicy;
    editableSurfaces?: readonly EditableSurfaceDefinition[];
    editorProfile?: ResolvedPageEditorProfile;
    /** The site's data blocks, for the body's palette and form. */
    dataBlocks?: readonly BlockDefinition[];
    isAdmin?: boolean;
    canPublish?: boolean;
    editMode?: boolean;
    translationMode?: boolean;
    messages?: LocaleMessages;
    navigation?: NavItem[];
    settings?: CoreSiteSettings;
    user?: unknown;
  }
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { isPairedFrontendTranslationView } from '@carlinacms/sveltekit/editor/translation-view';
  import FrontendEditorAssets from '../FrontendEditorAssets.svelte';
  import RegularPage from '../RegularPage.svelte';
  import InPlaceEditor from './InPlaceEditor.svelte';
  import type { EditDraftOptions } from './edit-draft.svelte';

  /**
   * Edit mode for a site's own page component: wrap the component the public
   * page renders, and its edit primitives become editable in place. Import
   * this only from an edit view that the public route loads on demand.
   *
   * The paired translation view keeps the page editor's own layout; `header`
   * and `footer` give it the site's chrome.
   */
  const {
    data,
    children,
    header,
    footer,
    managedBlock,
    managedBlockRenderer
  }: {
    data: EditShellData;
    children: Snippet;
    header?: Snippet;
    footer?: Snippet;
    managedBlock?: EditDraftOptions['managedBlock'];
    managedBlockRenderer?: EditDraftOptions['managedBlockRenderer'];
  } = $props();

  const paired = $derived(
    isPairedFrontendTranslationView(
      Boolean(data.editMode ?? true),
      Boolean(data.translationMode),
      data.page,
      data.alternate
    )
  );
</script>

<FrontendEditorAssets />

{#if paired}
  <!-- Imported statically so the translation view renders on the server. -->
  <RegularPage
    page={data.page}
    alternate={data.alternate}
    alternates={data.alternates}
    locales={data.locales}
    messages={data.messages}
    primaryLocale={data.primaryLocale}
    translationReviewPolicy={data.translationReviewPolicy}
    editableSurfaces={data.editableSurfaces}
    editorProfile={data.editorProfile}
    dataBlocks={data.dataBlocks}
    navigation={data.navigation ?? []}
    settings={data.settings as CoreSiteSettings}
    locale={data.locale as PageContent['locale']}
    user={data.user}
    editMode
    translationMode
    isAdmin={data.isAdmin}
    canPublish={data.canPublish}
    {managedBlock}
    {managedBlockRenderer}
    {header}
    {footer}
  />
{:else}
  {#key data.page.id}
    <InPlaceEditor
      page={data.page}
      alternate={data.alternate}
      alternates={data.alternates}
      locales={data.locales}
      locale={data.locale}
      primaryLocale={data.primaryLocale}
      translationReviewPolicy={data.translationReviewPolicy}
      editableSurfaces={data.editableSurfaces}
      editorProfile={data.editorProfile}
      dataBlocks={data.dataBlocks}
      isAdmin={data.isAdmin}
      canPublish={data.canPublish}
      {managedBlock}
      {managedBlockRenderer}
    >
      {@render children()}
    </InPlaceEditor>
  {/key}
{/if}
