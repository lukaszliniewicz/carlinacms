<script lang="ts">
  import { Image as ImageIcon, Pencil } from '@lucide/svelte';
  import { beforeNavigate } from '$app/navigation';
  import { onDestroy, tick, untrack, type Snippet } from 'svelte';
  import { splitAtManagedBlock } from '@carlinacms/sveltekit/content/dynamic-blocks';
  import type { BlockDefinition } from '@carlinacms/core/cms-registry';
  import type {
    CoreSiteSettings,
    HeroVariant,
    Locale,
    NavItem,
    PageContent,
    SiteLocale,
    TranslationBlockState,
    TranslationFieldState,
    TranslationReviewPolicy
  } from '@carlinacms/core/content-types';
  import type {
    EditableSurfaceDefinition,
    StructuredContentPayload
  } from '@carlinacms/core/editable-surfaces';
  import { structuredTranslationFieldPaths } from '@carlinacms/core/editable-field-paths';
  import {
    defaultPageEditorProfile,
    pageEditorFieldEnabled,
    type PageEditorFieldId,
    type ResolvedPageEditorProfile
  } from '@carlinacms/core/page-editor-profile';
  import {
    contentRendererLabels,
    fallbackLocaleMessages,
    type LocaleMessages
  } from '@carlinacms/sveltekit/i18n/messages';
  import {
    cloneTranslationBlockState,
    cloneTranslationFieldState
  } from '@carlinacms/sveltekit/editor/translation-state';
  import {
    publicationReviewDecision,
    requiredTranslationFieldKeys,
    translationReviewPending as isTranslationReviewPending
  } from '@carlinacms/sveltekit/editor/translation-review';
  import {
    cloneStructuredContent,
    type StructuredEditorContext
  } from '@carlinacms/sveltekit/editor/structured-surfaces';
  import {
    adminEditorHref,
    findTranslationTarget,
    frontendTranslationHref,
    isPairedFrontendTranslationView
  } from '@carlinacms/sveltekit/editor/translation-view';
  import {
    focusEditorField,
    withFieldLabel
  } from '@carlinacms/sveltekit/editor/editor-issues';
  import {
    createDraftSession,
    installDraftLeaveGuard
  } from '@carlinacms/sveltekit/editor/draft-session.svelte';
  import {
    createPageApiTransport,
    type PagePairPayload
  } from '@carlinacms/sveltekit/editor/draft-transport';
  import InlineEditorToolbar from './InlineEditorToolbar.svelte';
  import DraftConflictNotice from './admin/DraftConflictNotice.svelte';
  import EditorIssueSummary from './admin/EditorIssueSummary.svelte';
  import ContentRenderer from './ContentRenderer.svelte';
  import ResponsiveImage from './ResponsiveImage.svelte';
  import type { HeroPanelValue } from './page-panels/types';
  import { serverTextParts } from '@carlinacms/sveltekit/i18n/server-text';
  import {
    useDefaultLabel,
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import SiteHeader from './SiteHeader.svelte';
  import { localizedPath } from '@carlinacms/sveltekit/seo';
  import { editingText } from './editable/editing.text';
  import { pagePanelsText } from './page-panels/page-panels.text';
  import { regularPageText } from './regular-page.text';

  const t = useInterfaceText(regularPageText);
  const serverText = useServerText();
  const defaultLabel = useDefaultLabel();
  const te = useInterfaceText(editingText);
  const tp = useInterfaceText(pagePanelsText);
  const format = useInterfaceFormat();

  type EditingRegion = 'h1' | 'introduction' | 'hero' | null;
  type ManagedBlockRenderer = (
    block: { kind: string; label: string },
    target: HTMLElement
  ) => void | (() => void);

  const {
    page,
    alternate,
    alternates = [],
    locales = [],
    locale,
    messages = fallbackLocaleMessages(locale),
    primaryLocale = 'en',
    translationReviewPolicy = 'advisory',
    navigation,
    settings: _settings,
    user,
    brand,
    themeStorageKey,
    editMode = false,
    translationMode = false,
    isAdmin = false,
    canPublish,
    children,
    editableSurfaces = [],
    editorProfile = defaultPageEditorProfile,
    dataBlocks,
    managedBlock,
    managedBlockRenderer,
    structuredEditor,
    header,
    footer
  }: {
    page: PageContent;
    alternate?: PageContent;
    alternates?: PageContent[];
    locales?: SiteLocale[];
    messages?: LocaleMessages;
    primaryLocale?: string;
    translationReviewPolicy?: TranslationReviewPolicy;
    editableSurfaces?: readonly EditableSurfaceDefinition[];
    editorProfile?: ResolvedPageEditorProfile;
    /** The site's data blocks, which the body's palette offers. */
    dataBlocks?: readonly BlockDefinition[];
    navigation: NavItem[];
    settings: CoreSiteSettings;
    locale: Locale;
    user?: unknown;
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
    editMode?: boolean;
    translationMode?: boolean;
    isAdmin?: boolean;
    canPublish?: boolean;
    children?: import('svelte').Snippet;
    managedBlock?: { kind: string; label: string; description?: string };
    managedBlockRenderer?: ManagedBlockRenderer;
    structuredEditor?: Snippet<[StructuredEditorContext]>;
    header?: Snippet;
    footer?: Snippet;
  } = $props();

  const editorDialogComponent = $derived(
    editMode
      ? import('./admin/EditorDialog.svelte').then((module) => module.default)
      : Promise.resolve(null)
  );
  const rendererLabels = $derived(contentRendererLabels(messages));
  const targetLocaleSelectorComponent = $derived(
    editMode
      ? import('./TargetLocaleSelector.svelte').then((module) => module.default)
      : Promise.resolve(null)
  );
  const richTextEditorComponent = $derived(
    editMode
      ? import('./admin/RichTextEditor.svelte').then((module) => module.default)
      : Promise.resolve(null)
  );
  const translationWorkspaceComponent = $derived(
    editMode
      ? import('./admin/TranslationWorkspace.svelte').then(
          (module) => module.default
        )
      : Promise.resolve(null)
  );
  const structuredSurfaceEditorComponent = $derived(
    editMode
      ? import('./admin/StructuredSurfaceEditor.svelte').then(
          (module) => module.default
        )
      : Promise.resolve(null)
  );

  const currentPath = $derived(localizedPath(page));
  const enabled = (field: PageEditorFieldId) =>
    pageEditorFieldEnabled(editorProfile, field, 'frontend');
  const headingEnabled = $derived(enabled('heading'));
  const introductionEnabled = $derived(enabled('introduction'));
  const bodyEnabled = $derived(enabled('body'));
  const heroEnabled = $derived(enabled('hero'));
  const structuredContentEnabled = $derived(enabled('structuredContent'));
  const editorSurfaces = $derived(
    structuredContentEnabled ? editableSurfaces : []
  );
  const alternateHref = $derived(
    alternate ? localizedPath(alternate) : undefined
  );
  const translationTarget = $derived(findTranslationTarget(page, alternate));
  const translationHref = $derived(frontendTranslationHref(translationTarget));
  const pairedTranslationView = $derived(
    isPairedFrontendTranslationView(editMode, translationMode, page, alternate)
  );
  const fullEditorPage = $derived(translationTarget ?? page);
  const fullEditorHref = $derived(
    adminEditorHref(fullEditorPage, pairedTranslationView)
  );
  const pageDynamicBlock = $derived(managedBlock);
  const initialPage = untrack(() => page);
  const initialSourcePage = untrack(() => alternate);
  let editing = $state<EditingRegion>(null);
  let h1 = $state(initialPage.h1);
  let introduction = $state(initialPage.introduction);
  let bodyHtml = $state(initialPage.bodyHtml);
  let heroSrc = $state<string | undefined>(initialPage.hero);
  let heroVariant = $state<HeroVariant>(
    initialPage.heroVariant === 'overlay' ? 'overlay' : 'split'
  );
  let heroMediaId = $state<string | null>(
    initialPage.hero?.match(/^\/media\/([^/]+)$/)?.[1] ?? null
  );
  let heroAlt = $state(initialPage.heroAlt ?? '');
  let heroDecorative = $state(Boolean(initialPage.heroDecorative));
  let heroFocalX = $state(initialPage.heroFocalX ?? 50);
  let heroFocalY = $state(initialPage.heroFocalY ?? 50);
  let translationBlockState = $state<TranslationBlockState>(
    cloneTranslationBlockState(initialPage.translationBlockState)
  );
  let translationFieldState = $state<TranslationFieldState>(
    cloneTranslationFieldState(initialPage.translationFieldState)
  );
  let structuredContent = $state<StructuredContentPayload>(
    cloneStructuredContent(initialPage.structuredContent)
  );
  let sourceStructuredContent = $state<StructuredContentPayload>(
    cloneStructuredContent(initialSourcePage?.structuredContent)
  );
  const translationDraft = $state({
    h1: initialPage.h1,
    introduction: initialPage.introduction,
    bodyHtml: initialPage.bodyHtml,
    heroVariant: String(initialPage.heroVariant ?? 'split'),
    heroAlt: initialPage.heroAlt ?? '',
    seoTitle: initialPage.seo.title,
    metaDescription: initialPage.seo.description,
    socialTitle: initialPage.seo.socialTitle ?? '',
    socialDescription: initialPage.seo.socialDescription ?? '',
    socialImageAlt: initialPage.seo.socialImageAlt
  });
  const sourceTranslationSeed = {
    h1: initialSourcePage?.h1 ?? '',
    introduction: initialSourcePage?.introduction ?? '',
    bodyHtml: initialSourcePage?.bodyHtml ?? '',
    heroVariant: String(initialSourcePage?.heroVariant ?? 'split'),
    heroAlt: initialSourcePage?.heroAlt ?? '',
    seoTitle: initialSourcePage?.seo.title ?? '',
    metaDescription: initialSourcePage?.seo.description ?? '',
    socialTitle: initialSourcePage?.seo.socialTitle ?? '',
    socialDescription: initialSourcePage?.seo.socialDescription ?? '',
    socialImageAlt: initialSourcePage?.seo.socialImageAlt ?? ''
  };
  const sourceTranslationDraft = $state({ ...sourceTranslationSeed });
  let sourceTranslationBaseline = $state(JSON.stringify(sourceTranslationSeed));
  // baseline intentionally snapshots the loaded structured source
  // svelte-ignore state_referenced_locally
  let sourceStructuredBaseline = $state(
    JSON.stringify(sourceStructuredContent)
  );
  const sourceDraftDirty = $derived(
    JSON.stringify(sourceTranslationDraft) !== sourceTranslationBaseline ||
      JSON.stringify(sourceStructuredContent) !== sourceStructuredBaseline
  );
  let editBothPages = $state(true);
  let paletteOpen = $state(false);
  /** The server's message for the latest accepted save, for the toolbar. */
  let savedMessage = $state('');
  const recordOf = (value: unknown): Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const targetPayload = (): Record<string, unknown> => ({
    id: page.id,
    h1,
    introduction,
    bodyHtml,
    heroVariant,
    heroMediaId,
    heroAlt,
    heroDecorative,
    heroFocalX,
    heroFocalY,
    seoTitle: pairedTranslationView
      ? translationDraft.seoTitle
      : page.seo.title,
    metaDescription: pairedTranslationView
      ? translationDraft.metaDescription
      : page.seo.description,
    socialTitle: pairedTranslationView
      ? translationDraft.socialTitle
      : (page.seo.socialTitle ?? ''),
    socialDescription: pairedTranslationView
      ? translationDraft.socialDescription
      : (page.seo.socialDescription ?? ''),
    socialImageAlt: pairedTranslationView
      ? translationDraft.socialImageAlt
      : page.seo.socialImageAlt,
    excludeFromSearch: Boolean(page.seo.excludeFromSearch),
    translationBlockState: pairedTranslationView
      ? cloneTranslationBlockState(translationBlockState)
      : undefined,
    translationFieldState: pairedTranslationView
      ? cloneTranslationFieldState(translationFieldState)
      : undefined,
    structuredContent: editorSurfaces.length ? structuredContent : undefined
  });
  /** The source values sent with the page pair in flight. */
  let pairSubmission: {
    source: typeof sourceTranslationDraft;
    structuredContent: string;
  } | null = null;
  const sourcePayload = (): Record<string, unknown> => {
    const submitted = { ...sourceTranslationDraft };
    pairSubmission = {
      source: submitted,
      structuredContent: JSON.stringify(sourceStructuredContent)
    };
    return {
      id: alternate?.id,
      ...submitted,
      structuredContent: editorSurfaces.length
        ? sourceStructuredContent
        : undefined,
      heroMediaId: alternate?.hero?.match(/^\/media\/([^/]+)$/)?.[1],
      heroDecorative: Boolean(alternate?.heroDecorative),
      heroFocalX: alternate?.heroFocalX ?? 50,
      heroFocalY: alternate?.heroFocalY ?? 50,
      excludeFromSearch: Boolean(alternate?.seo.excludeFromSearch)
    };
  };
  const applySaved = (
    body: Record<string, unknown>,
    info: { current: boolean; published: boolean; pair: boolean }
  ) => {
    savedMessage =
      typeof body.message === 'string'
        ? serverText({ message: body.message, ...serverTextParts(body) })
        : '';
    const saved = info.pair ? recordOf(body.target) : body;
    if (info.pair) {
      const savedSource = recordOf(body.source);
      const submitted = pairSubmission;
      pairSubmission = null;
      if (submitted) {
        // The saved source becomes the baseline, so later source edits make
        // the next save a pair save again.
        sourceTranslationBaseline = JSON.stringify({
          ...submitted.source,
          bodyHtml:
            typeof savedSource.bodyHtml === 'string'
              ? savedSource.bodyHtml
              : submitted.source.bodyHtml
        });
        sourceStructuredBaseline = savedSource.structuredContent
          ? JSON.stringify(savedSource.structuredContent)
          : submitted.structuredContent;
      }
      if (info.current) {
        if (typeof savedSource.bodyHtml === 'string')
          sourceTranslationDraft.bodyHtml = savedSource.bodyHtml;
        if (savedSource.structuredContent)
          sourceStructuredContent = cloneStructuredContent(
            savedSource.structuredContent as StructuredContentPayload
          );
      }
    }
    // Edits made while the request was in flight stay as they are.
    if (!info.current) return;
    if (typeof saved.bodyHtml === 'string') {
      bodyHtml = saved.bodyHtml;
      translationDraft.bodyHtml = saved.bodyHtml;
    }
    if (saved.heroVariant === 'overlay' || saved.heroVariant === 'split')
      heroVariant = saved.heroVariant;
    if ('hero' in saved)
      heroSrc = typeof saved.hero === 'string' ? saved.hero : undefined;
    if (typeof saved.heroFocalX === 'number') heroFocalX = saved.heroFocalX;
    if (typeof saved.heroFocalY === 'number') heroFocalY = saved.heroFocalY;
    if (saved.translationBlockState)
      translationBlockState = cloneTranslationBlockState(
        saved.translationBlockState as TranslationBlockState
      );
    if (saved.translationFieldState)
      translationFieldState = cloneTranslationFieldState(
        saved.translationFieldState as TranslationFieldState
      );
    if (saved.structuredContent)
      structuredContent = cloneStructuredContent(
        saved.structuredContent as StructuredContentPayload
      );
  };
  const session = createDraftSession<Record<string, unknown>, PagePairPayload>({
    transport: createPageApiTransport({
      pageId: initialPage.id,
      ...(initialSourcePage ? { pageGroupId: initialPage.pageGroupId } : {})
    }),
    lockVersion: initialPage.lockVersion,
    sourceLockVersion: initialSourcePage?.lockVersion ?? 1,
    isLive: Boolean(initialPage.isLive),
    hasUnpublishedChanges: Boolean(initialPage.hasUnpublishedChanges),
    payload: targetPayload,
    pairChanged: () =>
      Boolean(pairedTranslationView && alternate && sourceDraftDirty),
    pairPayload: () => ({ source: sourcePayload(), target: targetPayload() }),
    applySaved
  });
  installDraftLeaveGuard(session, {
    beforeNavigate,
    message: te('leavePage')
  });
  onDestroy(() => session.dispose());
  /**
   * Saves and publishes may wait for a draft save in flight, but not for a
   * publication change or a conflict.
   */
  const actionsDisabled = $derived(
    Boolean(session.conflict) ||
      session.pending === 'publish' ||
      session.pending === 'unpublish'
  );
  const hasBlockers = $derived(
    session.publishIssues.blockers.length > 0 ||
      session.draftIssues.blockers.length > 0
  );
  const fieldInvalid = (key: string) =>
    session.issues.fields[key]?.length ? true : undefined;
  const fieldDescribedBy = (key: string) =>
    session.issues.fields[key]?.length ? `inline-${key}-issues` : undefined;
  const managedContent = $derived(
    managedBlock ? splitAtManagedBlock(bodyHtml, managedBlock.kind) : null
  );
  const requiredTranslationFields = $derived(
    requiredTranslationFieldKeys(enabled)
  );
  const structuredTranslationPaths = $derived(
    structuredTranslationFieldPaths(editorSurfaces, sourceStructuredContent)
  );
  const translationReviewPending = $derived(
    isTranslationReviewPending({
      isTranslation: Boolean(page.sourcePageId && alternate),
      requiredFields: requiredTranslationFields,
      structuredPaths: structuredTranslationPaths,
      fieldState: translationFieldState,
      checkBlocks: bodyEnabled,
      blockState: translationBlockState,
      sourceBodyHtml: sourceTranslationDraft.bodyHtml
    })
  );

  const dirty = () => {
    if (session.disposed) return;
    session.markChanged();
  };
  const translationChanged = (change: {
    sourceDraft: typeof sourceTranslationDraft;
    draft: typeof translationDraft;
    blockState: TranslationBlockState;
    fieldState: TranslationFieldState;
    sourceStructuredContent: StructuredContentPayload;
    structuredContent: StructuredContentPayload;
  }) => {
    Object.assign(sourceTranslationDraft, change.sourceDraft);
    Object.assign(translationDraft, change.draft);
    h1 = change.draft.h1;
    introduction = change.draft.introduction;
    bodyHtml = change.draft.bodyHtml;
    heroVariant = change.draft.heroVariant === 'overlay' ? 'overlay' : 'split';
    heroAlt = change.draft.heroAlt;
    translationBlockState = change.blockState;
    translationFieldState = change.fieldState;
    sourceStructuredContent = change.sourceStructuredContent;
    structuredContent = change.structuredContent;
    dirty();
  };
  const open = (region: EditingRegion) => {
    editing = editing === region ? null : region;
  };
  const issueRegions: Readonly<Record<string, EditingRegion>> = {
    h1: 'h1',
    introduction: 'introduction',
    heroAlt: 'hero'
  };
  const fieldRendered: Record<string, () => boolean> = {
    h1: () => headingEnabled,
    introduction: () => introductionEnabled,
    heroAlt: () => heroEnabled,
    bodyHtml: () => bodyEnabled,
    // A site-supplied structured editor does not mark its fields.
    structuredContent: () => editorSurfaces.length > 0 && !structuredEditor
  };
  // The paired translation view lays out both pages itself and does not mark
  // its fields yet, so its issues are listed without a link.
  const issueFocusable = (target: string) =>
    !pairedTranslationView &&
    (fieldRendered[target.split(/[.[]/, 1)[0]]?.() ?? false);
  const focusIssue = async (target: string) => {
    const region = issueRegions[target];
    if (region) {
      editing = region;
      if (region === 'hero') await editorDialogComponent;
      await tick();
    }
    focusEditorField(document, target);
  };
  const issueSideLabels = $derived({
    source: alternate
      ? t('originalSide', { language: format.languageName(alternate.locale) })
      : '',
    target: t('translationSide', { language: format.languageName(locale) })
  });
  const heroPanelComponent = $derived(
    editing === 'hero' && !pairedTranslationView
      ? import('./page-panels/HeroPanel.svelte').then(
          (module) => module.default
        )
      : undefined
  );
  const mediaChoiceComponent = $derived(
    editing === 'hero' && pairedTranslationView
      ? import('./page-panels/MediaChoice.svelte').then(
          (module) => module.default
        )
      : undefined
  );
  const heroIssues = (key: string): string[] => {
    const coded = session.issues.codedFields[key];
    if (coded?.length)
      return coded.map((issue) =>
        serverText(withFieldLabel(issue, defaultLabel))
      );
    return [...(session.issues.fields[key] ?? [])];
  };
  const heroMedia = $derived({
    locale,
    sourceLocale: primaryLocale,
    locales,
    picker: 'inline' as const
  });
  /** Applies a change from the hero panel, or its image alone when paired. */
  const changeHero = (change: Partial<HeroPanelValue>) => {
    if (change.variant) {
      heroVariant = change.variant;
      translationDraft.heroVariant = change.variant;
    }
    if (change.mediaId !== undefined) heroMediaId = change.mediaId;
    if ('src' in change) heroSrc = change.src;
    if (change.alt !== undefined && change.alt !== heroAlt) {
      heroAlt = change.alt;
      translationDraft.heroAlt = change.alt;
      // A description taken from the library counts as translated.
      if (pairedTranslationView && change.mediaId)
        translationFieldState.heroAlt = { status: 'translated' };
    }
    if (change.decorative !== undefined) heroDecorative = change.decorative;
    if (change.focalX !== undefined) heroFocalX = change.focalX;
    if (change.focalY !== undefined) heroFocalY = change.focalY;
    dirty();
  };
  const removeHero = () => {
    heroMediaId = null;
    heroSrc = undefined;
    editing = null;
    dirty();
  };
  const saveDraft = () => {
    if (actionsDisabled) return;
    session.save();
  };
  const publishPage = () => {
    if (actionsDisabled) return;
    const decision = publicationReviewDecision(
      translationReviewPending,
      translationReviewPolicy,
      window
    );
    if (decision === null) return;
    // "Publish both" stays a pair publication even when a save in flight
    // stores the source before this request is sent.
    const pairEditing = pairedTranslationView && sourceDraftDirty;
    session.publish({
      ...(pairEditing ? { intent: 'publish-both' as const } : {}),
      reviewDecision: decision
    });
  };
  const loadNewerVersion = () => {
    if (session.unsavedChanges && !window.confirm(te('discardAndLoad'))) return;
    session.loadNewer();
  };
</script>

{#if header}
  {@render header()}
{:else}
  <SiteHeader
    {locale}
    {navigation}
    {alternates}
    {locales}
    {messages}
    {currentPath}
    {user}
    {editMode}
    {brand}
    {themeStorageKey}
  />
{/if}
{#if editMode}
  {#await targetLocaleSelectorComponent then TargetLocaleSelector}
    {#if TargetLocaleSelector}
      <TargetLocaleSelector
        {page}
        {alternates}
        {locales}
        {primaryLocale}
        dirty={session.unsavedChanges}
      />
    {/if}
  {/await}
{/if}
<main
  id="main-content"
  class="regular-main"
  class:inline-edit-mode={editMode}
  class:inline-translation-mode={pairedTranslationView}
>
  {#if !pairedTranslationView}
    <section
      class="page-hero"
      class:page-hero-overlay={heroVariant === 'overlay'}
      class:page-hero-split={heroVariant !== 'overlay'}
    >
      <div class="page-hero-copy">
        {#if page.eyebrow}<p class="eyebrow">{page.eyebrow}</p>{/if}
        <div
          class="inline-edit-region"
          class:inline-edit-active={editing === 'h1'}
          data-editor-field="h1"
        >
          {#if editMode && headingEnabled}<button
              class="inline-edit-trigger"
              type="button"
              lang={format.language}
              onclick={() => open('h1')}
              aria-label={t('editPageHeading')}
              ><Pencil aria-hidden="true" />{t('heading')}</button
            >{/if}
          {#if editing === 'h1' && headingEnabled}<input
              class="inline-heading-input"
              bind:value={h1}
              oninput={dirty}
              aria-label={te('pageHeading')}
              aria-invalid={fieldInvalid('h1')}
              aria-describedby={fieldDescribedBy('h1')}
            />{:else}<h1>{h1}</h1>{/if}
          {#if editMode}{@render inlineFieldIssues('h1')}{/if}
        </div>
        <div
          class="inline-edit-region"
          class:inline-edit-active={editing === 'introduction'}
          data-editor-field="introduction"
        >
          {#if editMode && introductionEnabled}<button
              class="inline-edit-trigger"
              type="button"
              lang={format.language}
              onclick={() => open('introduction')}
              aria-label={t('editIntroduction')}
              ><Pencil aria-hidden="true" />{te('introduction')}</button
            >{/if}
          {#if editing === 'introduction' && introductionEnabled}<textarea
              class="inline-introduction-input"
              bind:value={introduction}
              oninput={dirty}
              rows="5"
              aria-label={te('introduction')}
              aria-invalid={fieldInvalid('introduction')}
              aria-describedby={fieldDescribedBy('introduction')}
            ></textarea>{:else}<p>
              {introduction}
            </p>{/if}
          {#if editMode}{@render inlineFieldIssues('introduction')}{/if}
        </div>
        {#if page.needsReview && user}<span
            class="review-badge"
            lang={format.language}>{t('editorialReviewNeeded')}</span
          >{/if}
      </div>
      {#if heroSrc || (editMode && heroEnabled)}
        <figure
          class="inline-edit-region inline-hero-region"
          class:inline-edit-active={editing === 'hero'}
          class:inline-empty-media={!heroSrc}
        >
          {#if heroSrc}<ResponsiveImage
              src={heroSrc}
              source={heroSrc === page.hero ? page.heroMedia : undefined}
              alt={heroDecorative ? '' : heroAlt}
              width={1600}
              height={1000}
              sizes={heroVariant === 'overlay'
                ? '100vw'
                : '(min-width: 960px) 48vw, 100vw'}
              loading="eager"
              focalX={heroFocalX}
              focalY={heroFocalY}
            />{:else}<div
              class="inline-media-placeholder"
              lang={format.language}
            >
              <ImageIcon aria-hidden="true" /><span>{t('noHeroImage')}</span>
            </div>{/if}
          {#if editMode && heroEnabled && heroVariant !== 'overlay'}<button
              class="inline-edit-trigger inline-image-trigger"
              type="button"
              lang={format.language}
              aria-haspopup="dialog"
              onclick={() => open('hero')}
              aria-label={t('changeHeroImageOrLayout')}
              ><ImageIcon aria-hidden="true" />{t('heroSettings')}</button
            >{/if}
          {#if editing === 'hero' && heroEnabled}
            {#await editorDialogComponent then EditorDialog}
              {#if EditorDialog}
                <EditorDialog
                  eyebrow={t('heroPresentationEyebrow')}
                  title={t('heroDesignTitle')}
                  description={t('heroDesignDescription')}
                  closeLabel={t('closeHeroSettings')}
                  size="wide"
                  onclose={() => (editing = null)}
                >
                  {#await heroPanelComponent then HeroPanel}
                    {#if HeroPanel}
                      <HeroPanel
                        value={{
                          mediaId: heroMediaId,
                          src: heroSrc,
                          variant: heroVariant,
                          alt: heroAlt,
                          decorative: heroDecorative,
                          focalX: heroFocalX,
                          focalY: heroFocalY
                        }}
                        issues={heroIssues}
                        fallbacks={{ h1 }}
                        media={heroMedia}
                        onchange={changeHero}
                        onremove={removeHero}
                      />
                    {/if}
                  {/await}
                </EditorDialog>
              {/if}
            {/await}
          {/if}
        </figure>
        {#if editMode && heroEnabled && heroVariant === 'overlay'}<button
            class="inline-edit-trigger inline-image-trigger overlay-hero-settings-trigger"
            type="button"
            lang={format.language}
            aria-haspopup="dialog"
            onclick={() => open('hero')}
            aria-label={t('changeHeroImageOrLayout')}
            ><ImageIcon aria-hidden="true" />{t('heroSettings')}</button
          >{/if}
      {/if}
    </section>
  {/if}
  <article
    class="page-content"
    class:translation-page-content={pairedTranslationView}
  >
    <div class="inline-body-region">
      {#if pairedTranslationView && alternate}
        {#await translationWorkspaceComponent}
          <p class="form-status" aria-live="polite" lang={format.language}>
            {t('loadingTranslationEditor')}
          </p>
        {:then TranslationWorkspace}
          {#if TranslationWorkspace}
            <TranslationWorkspace
              source={alternate}
              target={page}
              initialDraft={translationDraft}
              initialSourceDraft={sourceTranslationDraft}
              initialBlockState={translationBlockState}
              initialFieldState={translationFieldState}
              initialStructuredContent={structuredContent}
              initialSourceStructuredContent={sourceStructuredContent}
              editableSurfaces={editorSurfaces}
              {editorProfile}
              surface="frontend"
              editorRole={isAdmin ? 'admin' : 'editor'}
              {locales}
              dynamicBlock={pageDynamicBlock}
              {dataBlocks}
              heroPreview={{
                src: heroSrc,
                alt: heroAlt,
                decorative: heroDecorative,
                focalX: heroFocalX,
                focalY: heroFocalY
              }}
              initialEditBoth={editBothPages}
              bind:paletteOpen
              onedithero={heroEnabled ? () => open('hero') : undefined}
              onmodechange={(enabled) => (editBothPages = enabled)}
              onchange={translationChanged}
            />
          {/if}
        {/await}
        {#if editing === 'hero' && heroEnabled}
          {#await editorDialogComponent then EditorDialog}
            {#if EditorDialog}
              <EditorDialog
                eyebrow={t('translationEyebrow')}
                title={t('changeTranslationHeroImageTitle')}
                description={t('changeTranslationHeroDescription')}
                closeLabel={t('closeImageChooser')}
                size="wide"
                onclose={() => (editing = null)}
              >
                {#await mediaChoiceComponent then MediaChoice}
                  {#if MediaChoice}
                    <MediaChoice
                      text={{
                        empty: tp('heroImageEmpty'),
                        choose: tp('chooseHeroImage'),
                        replace: tp('replaceHeroImage'),
                        remove: tp('removeHeroImage')
                      }}
                      value={{
                        mediaId: heroMediaId,
                        src: heroSrc,
                        alt: heroAlt,
                        decorative: heroDecorative,
                        focalX: heroFocalX,
                        focalY: heroFocalY
                      }}
                      describe={false}
                      decorative
                      focus
                      mediaIssues={heroIssues('heroMediaId')}
                      media={heroMedia}
                      onchange={changeHero}
                      onremove={removeHero}
                    />
                  {/if}
                {/await}
              </EditorDialog>
            {/if}
          {/await}
        {/if}
      {:else if editMode}
        {#if bodyEnabled}
          {#await richTextEditorComponent}
            <p class="form-status" aria-live="polite" lang={format.language}>
              {t('loadingPageEditor')}
            </p>
          {:then RichTextEditor}
            {#if RichTextEditor}
              <div class="inline-body-field" data-editor-field="bodyHtml">
                {@render inlineFieldIssues('bodyHtml')}
                <RichTextEditor
                  value={bodyHtml}
                  {locale}
                  dynamicBlock={pageDynamicBlock}
                  {managedBlockRenderer}
                  {dataBlocks}
                  allowedBlocks={editorProfile.allowedBlocks}
                  variant="inline"
                  ariaDescribedBy={fieldDescribedBy('bodyHtml')}
                  bind:paletteOpen
                  onchange={(html) => {
                    bodyHtml = html;
                    dirty();
                  }}
                />
              </div>
            {/if}
          {/await}
        {:else}
          <ContentRenderer html={bodyHtml} {...rendererLabels} />
        {/if}
        {#if editorSurfaces.length}
          {#if structuredEditor}
            {@render structuredEditor({
              value: structuredContent,
              role: isAdmin ? 'admin' : 'editor',
              locale,
              sourceLocale: primaryLocale,
              locales,
              issues: session.issues.structured,
              onchange: (next) => {
                structuredContent = next;
                dirty();
              }
            })}
          {:else}
            <section
              class="inline-structured-editor"
              aria-label={t('structuredEditorLabel')}
              data-editor-field="structuredContent"
            >
              <header lang={format.language}>
                <strong>{t('structuredHeading')}</strong>
                <span>{t('structuredHelp')}</span>
              </header>
              {#await structuredSurfaceEditorComponent}
                <p
                  class="form-status"
                  aria-live="polite"
                  lang={format.language}
                >
                  {t('loadingStructuredEditor')}
                </p>
              {:then StructuredSurfaceEditor}
                {#if StructuredSurfaceEditor}
                  {@render inlineFieldIssues('structuredContent')}
                  <StructuredSurfaceEditor
                    surfaces={editorSurfaces}
                    value={structuredContent}
                    role={isAdmin ? 'admin' : 'editor'}
                    {locale}
                    sourceLocale={primaryLocale}
                    {locales}
                    compact
                    issues={session.issues.structured}
                    onchange={(next) => {
                      structuredContent = next;
                      dirty();
                    }}
                  />
                {/if}
              {/await}
            </section>
          {/if}
        {/if}
      {:else if managedContent}
        {#if managedContent.before.trim()}<ContentRenderer
            html={managedContent.before}
            {...rendererLabels}
          />{/if}
        {#if children}{@render children()}{/if}
        {#if managedContent.after.trim()}<ContentRenderer
            html={managedContent.after}
            {...rendererLabels}
          />{/if}
      {:else}
        <ContentRenderer html={bodyHtml} {...rendererLabels} />
      {/if}
    </div>
    {#if !managedContent && children}{@render children()}{/if}
  </article>
</main>
{@render footer?.()}

{#snippet conflictNotice()}
  <DraftConflictNotice
    canOverwrite={session.canOverwrite}
    busy={session.busy}
    onload={loadNewerVersion}
    onoverwrite={() => session.overwrite()}
  />
{/snippet}

{#snippet issueNotice()}
  <!-- The toolbar's full editor may open the translation; fixes belong to
       the page being edited. -->
  {@const elsewhere = pairedTranslationView
    ? undefined
    : { href: adminEditorHref(page), label: te('fixInFullEditor') }}
  {#if session.publishIssues.blockers.length}
    <EditorIssueSummary
      heading={te('publishingBlocked')}
      issues={session.publishIssues.blockers}
      warnings={session.publishIssues.warnings}
      codedWarnings={session.publishIssues.codedWarnings}
      sideLabels={issueSideLabels}
      onfocus={(target) => void focusIssue(target)}
      canFocus={issueFocusable}
      {elsewhere}
    />
  {/if}
  {#if session.draftIssues.blockers.length}
    <EditorIssueSummary
      heading={te('latestChangesNotSaved')}
      issues={session.draftIssues.blockers}
      sideLabels={issueSideLabels}
      onfocus={(target) => void focusIssue(target)}
      canFocus={issueFocusable}
      {elsewhere}
    />
  {/if}
{/snippet}

{#snippet inlineFieldIssues(key: string)}
  {#if session.issues.codedFields[key]?.length}
    <div class="inline-field-issues" id={`inline-${key}-issues`}>
      {#each session.issues.codedFields[key] as issue, index (index)}<p>
          {serverText(withFieldLabel(issue, defaultLabel))}
        </p>{/each}
    </div>
  {:else if session.issues.fields[key]?.length}
    <div class="inline-field-issues" id={`inline-${key}-issues`}>
      {#each session.issues.fields[key] as issue, index (index)}<p>
          {issue}
        </p>{/each}
    </div>
  {/if}
{/snippet}

{#if editMode}
  <InlineEditorToolbar
    {locale}
    status={session.status}
    pending={session.pending}
    message={session.status === 'error' ? session.message : savedMessage}
    exitHref={currentPath}
    {fullEditorHref}
    {alternateHref}
    {translationHref}
    translationMode={pairedTranslationView}
    pairEditing={pairedTranslationView && sourceDraftDirty}
    {paletteOpen}
    {isAdmin}
    {canPublish}
    onadd={bodyEnabled ? () => (paletteOpen = !paletteOpen) : undefined}
    {actionsDisabled}
    onsave={saveDraft}
    onpublish={publishPage}
    onretry={session.canRetry ? () => session.retry() : undefined}
    notice={session.conflict
      ? conflictNotice
      : hasBlockers
        ? issueNotice
        : undefined}
  />
{/if}
