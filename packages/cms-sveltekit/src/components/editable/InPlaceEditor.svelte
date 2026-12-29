<script lang="ts">
  import { ListPlus } from '@lucide/svelte';
  import { beforeNavigate, replaceState } from '$app/navigation';
  import { onDestroy, onMount, tick, untrack, type Snippet } from 'svelte';
  import type {
    PageContent,
    SiteLocale,
    TranslationReviewPolicy
  } from '@carlinacms/core/content-types';
  import type { EditableSurfaceDefinition } from '@carlinacms/core/editable-surfaces';
  import { structuredTranslationFieldPaths } from '@carlinacms/core/editable-field-paths';
  import {
    defaultPageEditorProfile,
    type ResolvedPageEditorProfile
  } from '@carlinacms/core/page-editor-profile';
  import {
    createDraftSession,
    installDraftLeaveGuard,
    type DraftSession
  } from '@carlinacms/sveltekit/editor/draft-session.svelte';
  import { createPageApiTransport } from '@carlinacms/sveltekit/editor/draft-transport';
  import {
    focusEditorField,
    issuePathWithin,
    noEditorIssues
  } from '@carlinacms/sveltekit/editor/editor-issues';
  import { cloneStructuredContent } from '@carlinacms/sveltekit/editor/structured-surfaces';
  import {
    cloneTranslationBlockState,
    cloneTranslationFieldState
  } from '@carlinacms/sveltekit/editor/translation-state';
  import {
    publicationReviewDecision,
    requiredTranslationFieldKeys,
    translationReviewPending
  } from '@carlinacms/sveltekit/editor/translation-review';
  import {
    adminEditorHref,
    findTranslationTarget,
    frontendTranslationHref
  } from '@carlinacms/sveltekit/editor/translation-view';
  import { localizedPath } from '@carlinacms/sveltekit/seo';
  import {
    currentInterfaceLanguage,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { serverTextParts } from '@carlinacms/sveltekit/i18n/server-text';
  import { localizeSiteLabels } from '@carlinacms/sveltekit/i18n/site-labels';
  import InlineEditorToolbar from '../InlineEditorToolbar.svelte';
  import TargetLocaleSelector from '../TargetLocaleSelector.svelte';
  import DraftConflictNotice from '../admin/DraftConflictNotice.svelte';
  import EditorIssueSummary from '../admin/EditorIssueSummary.svelte';
  import RemovedMarkupNotice from '../admin/RemovedMarkupNotice.svelte';
  import { provideEditableEditor } from './context';
  import {
    EditDraft,
    heroMediaId,
    pageFieldKey,
    provideEditDraft,
    type EditDraftOptions
  } from './edit-draft.svelte';
  import CollectionAddControl from './CollectionAddControl.svelte';
  import CollectionControl from './CollectionControl.svelte';
  import LinkControl from './LinkControl.svelte';
  import MediaControl from './MediaControl.svelte';
  import RichTextControl from './RichTextControl.svelte';
  import TextControl from './TextControl.svelte';
  import UndoNotice from './UndoNotice.svelte';
  import ValueControl from './ValueControl.svelte';
  import VisibleControl from './VisibleControl.svelte';
  import { editingText } from './editing.text';

  const {
    page,
    alternate,
    alternates = [],
    locales = [],
    locale,
    primaryLocale = 'en',
    translationReviewPolicy = 'advisory',
    editableSurfaces = [],
    editorProfile = defaultPageEditorProfile,
    isAdmin = false,
    canPublish,
    managedBlock,
    managedBlockRenderer,
    dataBlocks,
    children
  }: {
    page: PageContent;
    alternate?: PageContent;
    alternates?: PageContent[];
    locales?: SiteLocale[];
    locale: string;
    primaryLocale?: string;
    translationReviewPolicy?: TranslationReviewPolicy;
    editableSurfaces?: readonly EditableSurfaceDefinition[];
    editorProfile?: ResolvedPageEditorProfile;
    isAdmin?: boolean;
    canPublish?: boolean;
    managedBlock?: EditDraftOptions['managedBlock'];
    managedBlockRenderer?: EditDraftOptions['managedBlockRenderer'];
    dataBlocks?: EditDraftOptions['dataBlocks'];
    children: Snippet;
  } = $props();

  const t = useInterfaceText(editingText);
  const serverText = useServerText();

  // The draft belongs to the page that was loaded; a different page arrives
  // with a new view.
  const initialPage = untrack(() => page);
  const initialSource = untrack(() => alternate);

  // Site wording in the interface language the editor opened in. The edit
  // view has no language menu, so the language cannot change while it is open.
  const surfaces = untrack(() =>
    localizeSiteLabels(editableSurfaces, currentInterfaceLanguage())
  );

  let session: DraftSession | null = null;
  const draft = new EditDraft(
    untrack(() => ({
      page: initialPage,
      surfaces,
      profile: editorProfile,
      role: isAdmin ? ('admin' as const) : ('editor' as const),
      locale,
      sourceLocale: primaryLocale,
      locales,
      managedBlock,
      managedBlockRenderer,
      dataBlocks:
        dataBlocks &&
        localizeSiteLabels(dataBlocks, currentInterfaceLanguage()),
      changed: () => {
        if (session && !session.disposed) session.markChanged();
      },
      issues: () => session?.issues ?? noEditorIssues
    }))
  );
  provideEditDraft(draft);
  provideEditableEditor({
    controls: {
      text: TextControl,
      richText: RichTextControl,
      media: MediaControl,
      link: LinkControl,
      collection: CollectionControl,
      collectionAdd: CollectionAddControl,
      visible: VisibleControl,
      value: ValueControl
    }
  });

  let fieldState = $state(
    cloneTranslationFieldState(initialPage.translationFieldState)
  );
  let blockState = $state(
    cloneTranslationBlockState(initialPage.translationBlockState)
  );
  /** The server's message for the latest accepted save, for the toolbar. */
  let savedMessage = $state('');

  const payload = (): Record<string, unknown> => ({
    id: initialPage.id,
    h1: draft.h1,
    introduction: draft.introduction,
    eyebrow: draft.eyebrow,
    bodyHtml: draft.bodyHtml,
    heroVariant: draft.hero.variant,
    heroMediaId: draft.hero.mediaId,
    heroAlt: draft.hero.alt,
    heroDecorative: draft.hero.decorative,
    heroFocalX: draft.hero.focalX,
    heroFocalY: draft.hero.focalY,
    seoTitle: draft.settings.seoTitle,
    metaDescription: draft.settings.metaDescription,
    socialTitle: draft.settings.socialTitle,
    socialDescription: draft.settings.socialDescription,
    ...(draft.socialImageChanged
      ? { socialMediaId: draft.settings.socialMediaId }
      : {}),
    socialImageAlt: draft.settings.socialImageAlt,
    excludeFromSearch: draft.settings.excludeFromSearch,
    translationBlockState: undefined,
    translationFieldState: undefined,
    structuredContent: draft.surfaces.length ? draft.structured : undefined
  });

  const applySaved = (
    saved: Record<string, unknown>,
    info: { current: boolean }
  ) => {
    savedMessage =
      typeof saved.message === 'string'
        ? serverText({ message: saved.message, ...serverTextParts(saved) })
        : '';
    // Edits made while the request was in flight stay as they are.
    if (!info.current) return;
    if (typeof saved.bodyHtml === 'string') draft.bodyHtml = saved.bodyHtml;
    const hero = { ...draft.hero };
    if (saved.heroVariant === 'overlay' || saved.heroVariant === 'split')
      hero.variant = saved.heroVariant;
    if ('hero' in saved) {
      hero.src = typeof saved.hero === 'string' ? saved.hero : undefined;
      hero.mediaId = heroMediaId(hero.src);
    }
    if (typeof saved.heroFocalX === 'number') hero.focalX = saved.heroFocalX;
    if (typeof saved.heroFocalY === 'number') hero.focalY = saved.heroFocalY;
    draft.hero = hero;
    if (saved.translationFieldState)
      fieldState = cloneTranslationFieldState(
        saved.translationFieldState as PageContent['translationFieldState']
      );
    if (saved.translationBlockState)
      blockState = cloneTranslationBlockState(
        saved.translationBlockState as PageContent['translationBlockState']
      );
    if (saved.structuredContent)
      draft.structured = cloneStructuredContent(
        saved.structuredContent as PageContent['structuredContent']
      );
  };

  session = createDraftSession<Record<string, unknown>>({
    transport: createPageApiTransport({ pageId: initialPage.id }),
    lockVersion: initialPage.lockVersion,
    isLive: Boolean(initialPage.isLive),
    hasUnpublishedChanges: Boolean(initialPage.hasUnpublishedChanges),
    payload,
    applySaved
  });
  const editing = session;
  installDraftLeaveGuard(editing, {
    beforeNavigate,
    message: t('leavePage')
  });
  onDestroy(() => editing.dispose());

  /**
   * Saves and publishes may wait for a draft save in flight, but not for a
   * publication change or a conflict.
   */
  const actionsDisabled = $derived(
    Boolean(editing.conflict) ||
      editing.pending === 'publish' ||
      editing.pending === 'unpublish'
  );
  const hasNotices = $derived(
    editing.publishIssues.blockers.length > 0 ||
      editing.draftIssues.blockers.length > 0 ||
      editing.markupRefusal !== null ||
      editing.removedMarkup.length > 0
  );

  const reviewPending = $derived(
    translationReviewPending({
      isTranslation: Boolean(initialPage.sourcePageId && initialSource),
      requiredFields: requiredTranslationFieldKeys((field) =>
        draft.enabled(field)
      ),
      structuredPaths: structuredTranslationFieldPaths(
        draft.surfaces,
        cloneStructuredContent(initialSource?.structuredContent)
      ),
      fieldState,
      checkBlocks: draft.enabled('body'),
      blockState,
      sourceBodyHtml: initialSource?.bodyHtml ?? ''
    })
  );

  const currentPath = $derived(localizedPath(page));
  const translationTarget = $derived(findTranslationTarget(page, alternate));
  const alternateHref = $derived(
    alternate ? localizedPath(alternate) : undefined
  );

  // Placement is known once every primitive has mounted.
  let mounted = $state(false);
  onMount(async () => {
    await tick();
    mounted = true;
  });
  const unplaced = $derived(mounted ? draft.unplaced() : undefined);
  let panelOpen = $state(false);
  let panelButton = $state<HTMLButtonElement>();
  const panelComponent = $derived(
    panelOpen
      ? import('./FieldsPanel.svelte').then((module) => module.default)
      : undefined
  );
  const closePanel = () => {
    panelOpen = false;
    panelButton?.focus();
  };

  // A notice survives the reload that loads a replaced draft.
  const noticeKey = 'carlinacms-editor-notice';
  onMount(() => {
    const stored = sessionStorage.getItem(noticeKey);
    sessionStorage.removeItem(noticeKey);
    try {
      const notice = stored ? JSON.parse(stored) : null;
      if (notice?.page === initialPage.id && typeof notice.message === 'string')
        draft.announce(notice.message);
    } catch {
      // A notice from an older version of the editor: nothing to show.
    }
    // `?preview=1`, as the full editor's Preview link has it, opens the
    // page in the preview.
    if (new URL(window.location.href).searchParams.get('preview') === '1')
      draft.previewing = true;
  });

  const togglePreview = () => {
    draft.previewing = !draft.previewing;
    if (draft.previewing) {
      panelOpen = false;
      draft.paletteOpen = false;
      return;
    }
    // Back to editing, a reload should stay there.
    const url = new URL(window.location.href);
    if (url.searchParams.has('preview')) {
      url.searchParams.delete('preview');
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- The page's own address, already resolved, less one parameter.
      void replaceState(url, {});
    }
  };
  $effect(() => {
    const root = document.documentElement;
    root.classList.toggle('cms-previewing', draft.previewing);
    return () => root.classList.remove('cms-previewing');
  });

  let historyOpen = $state(false);
  const historyComponent = $derived(
    historyOpen
      ? import('./HistoryDialog.svelte').then((module) => module.default)
      : undefined
  );
  /** The draft was replaced on the server: load it. */
  const draftReplaced = (message: string) => {
    sessionStorage.setItem(
      noticeKey,
      JSON.stringify({ page: initialPage.id, message })
    );
    historyOpen = false;
    editing.loadNewer();
  };

  const saveDraft = () => {
    if (actionsDisabled) return;
    editing.save();
  };
  const publishPage = () => {
    if (actionsDisabled) return;
    const decision = publicationReviewDecision(
      reviewPending,
      translationReviewPolicy,
      window
    );
    if (decision === null) return;
    editing.publish({ reviewDecision: decision });
  };
  const loadNewerVersion = () => {
    if (editing.unsavedChanges && !window.confirm(t('discardAndLoad'))) return;
    editing.loadNewer();
  };

  const onPage = (target: string) =>
    [...document.querySelectorAll<HTMLElement>('[data-editor-field]')].some(
      (element) =>
        element.dataset.editorField &&
        issuePathWithin(target, element.dataset.editorField)
    );
  const issueFocusable = (target: string) =>
    typeof document !== 'undefined' &&
    (onPage(target) ||
      Boolean(
        unplaced?.anchors.some((anchor) => issuePathWithin(target, anchor))
      ));
  const focusIssue = async (target: string) => {
    // A field to fix is a field to edit.
    if (draft.previewing) {
      togglePreview();
      await tick();
    }
    if (focusEditorField(document, target)) return;
    panelOpen = true;
    await panelComponent;
    await tick();
    focusEditorField(document, target);
  };
</script>

<TargetLocaleSelector
  {page}
  {alternates}
  {locales}
  {primaryLocale}
  dirty={editing.unsavedChanges}
/>

{@render children()}

{#if historyOpen && historyComponent}
  {#await historyComponent then HistoryDialog}
    <HistoryDialog
      pageId={page.id}
      {isAdmin}
      published={editing.isLive}
      draftDiffers={editing.hasUnpublishedChanges}
      unsaved={editing.unsavedChanges}
      busy={editing.busy}
      lockVersion={editing.lockVersion}
      {surfaces}
      hold={() => editing.hold()}
      ondone={draftReplaced}
      onclose={() => (historyOpen = false)}
    />
  {/await}
{/if}

<!-- A preview changes nothing, so it offers nothing to take back. -->
<UndoNotice
  notice={draft.previewing ? null : draft.undoNotice}
  ondismiss={() => (draft.undoNotice = null)}
/>

{#if panelOpen && !draft.previewing && panelComponent && unplaced}
  {#await panelComponent then FieldsPanel}
    <FieldsPanel fields={unplaced} onclose={closePanel} />
  {/await}
{/if}

{#snippet conflictNotice()}
  <DraftConflictNotice
    canOverwrite={editing.canOverwrite}
    busy={editing.busy}
    onload={loadNewerVersion}
    onoverwrite={() => editing.overwrite()}
  />
{/snippet}

{#snippet issueNotice()}
  {const elsewhere = $derived({
    href: adminEditorHref(page),
    label: t('fixInFullEditor')
  })}
  {#if editing.publishIssues.blockers.length}
    <EditorIssueSummary
      heading={t('publishingBlocked')}
      issues={editing.publishIssues.blockers}
      warnings={editing.publishIssues.warnings}
      codedWarnings={editing.publishIssues.codedWarnings}
      onfocus={(target) => void focusIssue(target)}
      canFocus={issueFocusable}
      {elsewhere}
    />
  {/if}
  {#if editing.draftIssues.blockers.length}
    <EditorIssueSummary
      heading={t('latestChangesNotSaved')}
      issues={editing.draftIssues.blockers}
      onfocus={(target) => void focusIssue(target)}
      canFocus={issueFocusable}
      {elsewhere}
    />
  {/if}
  <RemovedMarkupNotice session={editing} />
{/snippet}

{#snippet more()}
  {#if unplaced?.count}
    <button
      bind:this={panelButton}
      type="button"
      class="cms-edit-more"
      aria-expanded={panelOpen}
      onclick={() => (panelOpen = !panelOpen)}
    >
      <ListPlus aria-hidden="true" /><span class="cms-tip">
        {t('moreFieldsWithCount', { count: unplaced.count })}
      </span>
    </button>
  {/if}
{/snippet}

<InlineEditorToolbar
  locale={locale as PageContent['locale']}
  status={editing.status}
  pending={editing.pending}
  message={editing.status === 'error' ? editing.message : savedMessage}
  exitHref={currentPath}
  fullEditorHref={adminEditorHref(page, false)}
  {alternateHref}
  translationHref={frontendTranslationHref(translationTarget)}
  paletteOpen={draft.paletteOpen}
  {isAdmin}
  {canPublish}
  onadd={draft.enabled('body') && draft.placed(pageFieldKey('body'))
    ? () => (draft.paletteOpen = !draft.paletteOpen)
    : undefined}
  {actionsDisabled}
  onsave={saveDraft}
  onpublish={publishPage}
  onretry={editing.canRetry ? () => editing.retry() : undefined}
  previewing={draft.previewing}
  onpreview={togglePreview}
  onhistory={() => (historyOpen = true)}
  notice={editing.conflict
    ? conflictNotice
    : hasNotices
      ? issueNotice
      : undefined}
  extra={more}
/>
