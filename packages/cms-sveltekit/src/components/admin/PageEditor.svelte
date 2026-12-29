<script lang="ts">
  import { beforeNavigate, invalidateAll } from '$app/navigation';
  import { cmsPath } from '../../paths';
  import { onDestroy, onMount, untrack } from 'svelte';
  import type { BlockDefinition } from '@carlinacms/core/cms-registry';
  import type {
    PageContent,
    SiteLocale,
    TranslationBlockState,
    TranslationFieldState,
    TranslationReviewPolicy,
    TranslationStatus
  } from '@carlinacms/core/content-types';
  import type {
    EditableSurfaceDefinition,
    StructuredContentPayload
  } from '@carlinacms/core/editable-surfaces';
  import {
    defaultPageEditorProfile,
    pageEditorFieldEnabled,
    type PageEditorFieldId,
    type ResolvedPageEditorProfile
  } from '@carlinacms/core/page-editor-profile';
  import { publicationReviewDecision as reviewDecisionFor } from '@carlinacms/sveltekit/editor/translation-review';
  import { structuredTranslationFieldPaths } from '@carlinacms/core/editable-field-paths';
  import {
    cloneTranslationBlockState,
    cloneTranslationFieldState
  } from '@carlinacms/sveltekit/editor/translation-state';
  import { cloneStructuredContent } from '@carlinacms/sveltekit/editor/structured-surfaces';
  import {
    focusEditorField,
    withFieldLabel
  } from '@carlinacms/sveltekit/editor/editor-issues';
  import {
    createDraftSession,
    installDraftLeaveGuard
  } from '@carlinacms/sveltekit/editor/draft-session.svelte';
  import {
    adminFormResult,
    createAdminFormTransport,
    type PagePairPayload,
    type PairIntent,
    type ReviewDecision
  } from '@carlinacms/sveltekit/editor/draft-transport';
  import RichTextEditor from './RichTextEditor.svelte';
  import StructuredSurfaceEditor from './StructuredSurfaceEditor.svelte';
  import TranslationWorkspace from './TranslationWorkspace.svelte';
  import HeroPanel from '../page-panels/HeroPanel.svelte';
  import SearchPanel from '../page-panels/SearchPanel.svelte';
  import SharingPanel from '../page-panels/SharingPanel.svelte';
  import type {
    HeroPanelValue,
    PanelMediaOptions,
    SearchPanelValue,
    SharingPanelValue
  } from '../page-panels/types';
  import DraftConflictNotice from './DraftConflictNotice.svelte';
  import PagePublicationPanel from './PagePublicationPanel.svelte';
  import EditorIssueSummary from './EditorIssueSummary.svelte';
  import RemovedMarkupNotice from './RemovedMarkupNotice.svelte';
  import {
    Check,
    Cloud,
    Columns2,
    ExternalLink,
    Eye,
    FilePenLine,
    History,
    Info,
    RotateCw,
    Send,
    TriangleAlert
  } from '@lucide/svelte';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import type { InterfaceTextKey } from '@carlinacms/sveltekit/i18n/interface-text';
  import {
    serverTextParts,
    translateServerText
  } from '@carlinacms/sveltekit/i18n/server-text';
  import {
    currentInterfaceLanguage,
    useDefaultLabel,
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import TargetLocaleSelector from '@carlinacms/sveltekit/components/TargetLocaleSelector.svelte';
  import { localizedPath } from '@carlinacms/sveltekit/seo';
  import { editingText } from '../editable/editing.text';
  import { pagePanelsText } from '../page-panels/page-panels.text';
  import { pageEditorText } from './page-editor.text';

  const t = useInterfaceText(pageEditorText);
  const te = useInterfaceText(editingText);
  const tp = useInterfaceText(pagePanelsText);
  const common = useInterfaceText(commonText);
  const serverText = useServerText();
  const defaultLabel = useDefaultLabel();
  const format = useInterfaceFormat();

  const translationStatusText: Record<
    TranslationStatus,
    InterfaceTextKey<typeof pageEditorText>
  > = {
    missing: 'translationMissing',
    in_progress: 'translationInProgress',
    needs_review: 'translationNeedsReview',
    current: 'translationCurrent',
    outdated: 'translationOutdated'
  };

  const {
    page,
    source,
    translationTarget,
    alternates = [],
    locales = [],
    primaryLocale = 'en',
    translationReviewPolicy = 'advisory',
    editableSurfaces = [],
    editorProfile = defaultPageEditorProfile,
    form,
    isAdmin,
    canPublish,
    dynamicBlock,
    dataBlocks,
    moduleNotice,
    publication,
    publicationForm,
    moved
  }: {
    page: PageContent;
    source?: PageContent;
    translationTarget?: PageContent;
    alternates?: PageContent[];
    locales?: SiteLocale[];
    primaryLocale?: string;
    translationReviewPolicy?: TranslationReviewPolicy;
    editableSurfaces?: readonly EditableSurfaceDefinition[];
    editorProfile?: ResolvedPageEditorProfile;
    form?: any;
    isAdmin: boolean;
    /** Publishers and administrators. Defaults to `isAdmin`. */
    canPublish?: boolean;
    /** The site's data blocks, which the body's palette offers. */
    dataBlocks?: readonly BlockDefinition[];
    dynamicBlock?: {
      kind: string;
      label: string;
      description?: string;
      adminPath?: string;
      translationGuidance?: string;
    };
    moduleNotice?: {
      heading: string;
      description: string;
      href: string;
      label: string;
    };
    /** The address and schedule panels; omitted where a module owns them. */
    publication?: {
      addressEditable: boolean;
      schedulable: boolean;
      schedule: {
        publishAt: string;
        snapshotLockVersion: number | null;
        error: string | null;
      } | null;
      scheduleVersion: number;
    };
    /** The result of an address or schedule form. */
    publicationForm?: any;
    /** Set after the address changed: whether a redirect was recorded. */
    moved?: string | null;
  } = $props();
  const enabled = (field: PageEditorFieldId) =>
    pageEditorFieldEnabled(editorProfile, field, 'admin');
  const headingEnabled = $derived(enabled('heading'));
  const introductionEnabled = $derived(enabled('introduction'));
  const bodyEnabled = $derived(enabled('body'));
  const heroEnabled = $derived(enabled('hero'));
  const seoEnabled = $derived(enabled('seo'));
  const structuredContentEnabled = $derived(enabled('structuredContent'));
  const editorSurfaces = $derived(
    structuredContentEnabled ? editableSurfaces : []
  );
  const localeName = $derived(format.languageName(page.locale));
  let translationMode = $state(untrack(() => Boolean(source)));
  let editBothPages = $state(true);
  /**
   * The result of a form the browser submitted before this editor started,
   * such as one sent without JavaScript.
   */
  const nativeResult = untrack(() => adminFormResult(form));
  const nativeSaved =
    nativeResult?.outcome.kind === 'saved' ? nativeResult.outcome : undefined;
  /** The latest page-pair or unpublish confirmation; the next edit clears it. */
  let notice = $state(
    nativeSaved && nativeResult?.request === 'unpublish'
      ? translateServerText(
          {
            message: String(nativeSaved.body.message ?? '').trim(),
            ...serverTextParts(nativeSaved.body)
          },
          currentInterfaceLanguage()
        )
      : ''
  );
  /** What the latest accepted request did, for the save status. */
  let savedKind = $state<'published' | 'draft'>(
    nativeSaved?.published ? 'published' : 'draft'
  );
  const savedLabel = $derived(
    savedKind === 'published' ? t('publishedLabel') : t('draftSavedLabel')
  );
  /** Until the editor runs, the browser checks the required fields itself. */
  let hydrated = $state(false);
  onMount(() => {
    hydrated = true;
  });
  let formElement: HTMLFormElement;
  let blockState = $state<TranslationBlockState>(
    untrack(() => cloneTranslationBlockState(page.translationBlockState))
  );
  let fieldState = $state<TranslationFieldState>(
    untrack(() => cloneTranslationFieldState(page.translationFieldState))
  );
  let structuredContent = $state<StructuredContentPayload>(
    untrack(() => cloneStructuredContent(page.structuredContent))
  );
  let sourceStructuredContent = $state<StructuredContentPayload>(
    untrack(() => cloneStructuredContent(source?.structuredContent))
  );
  const draft = $state(
    untrack(() => ({
      h1: form?.values?.h1 ?? page.h1,
      introduction: form?.values?.introduction ?? page.introduction,
      bodyHtml: form?.values?.bodyHtml ?? page.bodyHtml,
      heroVariant: String(
        form?.values?.heroVariant ?? page.heroVariant ?? 'split'
      ),
      heroAlt: form?.values?.heroAlt ?? page.heroAlt ?? '',
      seoTitle: form?.values?.seoTitle ?? page.seo.title,
      metaDescription: form?.values?.metaDescription ?? page.seo.description,
      socialTitle: form?.values?.socialTitle ?? page.seo.socialTitle ?? '',
      socialDescription:
        form?.values?.socialDescription ?? page.seo.socialDescription ?? '',
      socialImageAlt: form?.values?.socialImageAlt ?? page.seo.socialImageAlt
    }))
  );
  /** A media id posted back by a refused save, or the page's own. */
  const submittedMedia = (
    submitted: unknown,
    current: string | null
  ): string | null =>
    submitted === undefined
      ? current
      : typeof submitted === 'string' && submitted
        ? submitted
        : null;
  const mediaIdIn = (path?: string) =>
    path?.match(/^\/media\/([^/]+)/)?.[1] ?? null;
  /**
   * The page's images and switches. Kept apart from `draft`, whose text
   * fields the translation workspace and pair saves share.
   */
  const settings = $state(
    untrack(() => {
      const heroMediaId = submittedMedia(
        form?.values?.heroMediaId,
        mediaIdIn(page.hero)
      );
      const socialMediaId = submittedMedia(
        form?.values?.socialMediaId,
        page.seo.socialMediaId ?? mediaIdIn(page.seo.socialImage)
      );
      return {
        heroMediaId,
        // An image id is sent only once this editor changes it, so a page
        // whose image this editor cannot read keeps it.
        heroTouched: form?.values?.heroMediaId !== undefined,
        socialTouched: form?.values?.socialMediaId !== undefined,
        heroSrc:
          heroMediaId && heroMediaId === mediaIdIn(page.hero)
            ? page.hero
            : heroMediaId
              ? `/media/${heroMediaId}`
              : undefined,
        heroDecorative: Boolean(
          form?.values?.heroDecorative ?? page.heroDecorative
        ),
        heroFocalX: Number(form?.values?.heroFocalX ?? page.heroFocalX ?? 50),
        heroFocalY: Number(form?.values?.heroFocalY ?? page.heroFocalY ?? 50),
        excludeFromSearch: Boolean(
          form?.values?.excludeFromSearch ?? page.seo.excludeFromSearch
        ),
        socialMediaId,
        socialSrc: socialMediaId ? `/media/${socialMediaId}` : undefined
      };
    })
  );
  const panelMedia: PanelMediaOptions = $derived({
    locale: page.locale,
    sourceLocale: primaryLocale,
    locales,
    picker: 'dialog'
  });
  const panelIssues = (key: string): string[] => {
    const coded = session.issues.codedFields[key];
    if (coded?.length)
      return coded.map((issue) =>
        serverText(withFieldLabel(issue, defaultLabel))
      );
    return [...(session.issues.fields[key] ?? [])];
  };
  const panelFallbacks = $derived({
    h1: draft.h1,
    introduction: draft.introduction,
    heroAlt: draft.heroAlt,
    seoTitle: draft.seoTitle,
    metaDescription: draft.metaDescription
  });
  const heroValue = $derived<HeroPanelValue>({
    mediaId: settings.heroMediaId,
    src: settings.heroSrc,
    variant: draft.heroVariant === 'overlay' ? 'overlay' : 'split',
    alt: draft.heroAlt,
    decorative: settings.heroDecorative,
    focalX: settings.heroFocalX,
    focalY: settings.heroFocalY
  });
  const searchValue = $derived<SearchPanelValue>({
    seoTitle: draft.seoTitle,
    metaDescription: draft.metaDescription,
    excludeFromSearch: settings.excludeFromSearch
  });
  const sharingValue = $derived<SharingPanelValue>({
    socialTitle: draft.socialTitle,
    socialDescription: draft.socialDescription,
    socialMediaId: settings.socialMediaId,
    socialSrc: settings.socialSrc,
    socialImageAlt: draft.socialImageAlt
  });
  const changeHero = (change: Partial<HeroPanelValue>) => {
    if (change.variant) draft.heroVariant = change.variant;
    if (change.alt !== undefined) draft.heroAlt = change.alt;
    if (change.mediaId !== undefined) {
      settings.heroMediaId = change.mediaId;
      settings.heroTouched = true;
    }
    if ('src' in change) settings.heroSrc = change.src;
    if (change.decorative !== undefined)
      settings.heroDecorative = change.decorative;
    if (change.focalX !== undefined) settings.heroFocalX = change.focalX;
    if (change.focalY !== undefined) settings.heroFocalY = change.focalY;
    changed();
  };
  const changeSearch = (change: Partial<SearchPanelValue>) => {
    if (change.seoTitle !== undefined) draft.seoTitle = change.seoTitle;
    if (change.metaDescription !== undefined)
      draft.metaDescription = change.metaDescription;
    if (change.excludeFromSearch !== undefined)
      settings.excludeFromSearch = change.excludeFromSearch;
    changed();
  };
  const changeSharing = (change: Partial<SharingPanelValue>) => {
    if (change.socialTitle !== undefined)
      draft.socialTitle = change.socialTitle;
    if (change.socialDescription !== undefined)
      draft.socialDescription = change.socialDescription;
    if (change.socialMediaId !== undefined) {
      settings.socialMediaId = change.socialMediaId;
      settings.socialTouched = true;
    }
    if ('socialSrc' in change) settings.socialSrc = change.socialSrc;
    if (change.socialImageAlt !== undefined)
      draft.socialImageAlt = change.socialImageAlt;
    changed();
  };
  /**
   * The images this editor changed, as the save action reads them: absent
   * keeps an image, empty removes it. Sent from the draft, so the
   * translation view, which shows no image controls, saves them too.
   */
  const mediaFields = (): Record<string, string> => ({
    ...(settings.heroTouched
      ? { heroMediaId: settings.heroMediaId ?? '' }
      : {}),
    ...(settings.socialTouched
      ? { socialMediaId: settings.socialMediaId ?? '' }
      : {})
  });
  const sourceSeed = untrack(() => ({
    h1: source?.h1 ?? '',
    introduction: source?.introduction ?? '',
    bodyHtml: source?.bodyHtml ?? '',
    heroVariant: String(source?.heroVariant ?? 'split'),
    heroAlt: source?.heroAlt ?? '',
    seoTitle: source?.seo.title ?? '',
    metaDescription: source?.seo.description ?? '',
    socialTitle: source?.seo.socialTitle ?? '',
    socialDescription: source?.seo.socialDescription ?? '',
    socialImageAlt: source?.seo.socialImageAlt ?? ''
  }));
  let sourceBaseline = $state(JSON.stringify(sourceSeed));
  let sourceStructuredBaseline = $state(
    untrack(() => JSON.stringify(sourceStructuredContent))
  );
  const sourceDraft = $state({ ...sourceSeed });
  const sourceDraftDirty = $derived(
    JSON.stringify(sourceDraft) !== sourceBaseline ||
      JSON.stringify(sourceStructuredContent) !== sourceStructuredBaseline
  );
  const requiredTranslationFields = $derived(
    (
      [
        ['h1', 'heading'],
        ['introduction', 'introduction'],
        ['heroVariant', 'hero'],
        ['heroAlt', 'hero'],
        ['seoTitle', 'seo'],
        ['metaDescription', 'seo'],
        ['socialTitle', 'seo'],
        ['socialDescription', 'seo'],
        ['socialImageAlt', 'seo']
      ] as const
    )
      .filter(([, field]) => enabled(field))
      .map(([key]) => key)
  );
  const structuredTranslationPaths = $derived(
    structuredTranslationFieldPaths(editorSurfaces, sourceStructuredContent)
  );
  const translationReviewPending = $derived(
    Boolean(
      source &&
      (requiredTranslationFields.some(
        (key) => fieldState[key]?.status !== 'reviewed'
      ) ||
        structuredTranslationPaths.some(
          (path) => fieldState[path]?.status !== 'reviewed'
        ) ||
        (bodyEnabled &&
          (Object.values(blockState).some(
            (state) => state.status !== 'reviewed'
          ) ||
            [
              ...sourceDraft.bodyHtml.matchAll(
                /data-block-id=(?:"([^"]+)"|'([^']+)')/gi
              )
            ]
              .map((match) => match[1] ?? match[2])
              .some(
                (id) =>
                  !Object.values(blockState).some(
                    (state) => state.sourceBlockId === id
                  )
              ))))
    )
  );
  const pageDynamicBlock = $derived(dynamicBlock);
  const recordOf = (value: unknown): Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const serverMessage = (body: Record<string, unknown>) => {
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    return message ? serverText({ message, ...serverTextParts(body) }) : '';
  };

  /** The source values sent with the page pair in flight. */
  let pairSubmission: {
    source: typeof sourceDraft;
    structuredContent: string;
  } | null = null;
  const pairPayload = (): PagePairPayload => {
    const submittedSource = { ...sourceDraft };
    pairSubmission = {
      source: submittedSource,
      structuredContent: JSON.stringify(sourceStructuredContent)
    };
    return {
      source: {
        id: source?.id,
        ...submittedSource,
        heroMediaId: source?.hero?.match(/^\/media\/([^/]+)$/)?.[1],
        structuredContent: sourceStructuredContent,
        heroDecorative: Boolean(source?.heroDecorative),
        heroFocalX: source?.heroFocalX ?? 50,
        heroFocalY: source?.heroFocalY ?? 50,
        excludeFromSearch: Boolean(source?.seo.excludeFromSearch)
      },
      target: {
        id: page.id,
        ...draft,
        heroDecorative: settings.heroDecorative,
        ...(settings.heroTouched ? { heroMediaId: settings.heroMediaId } : {}),
        ...(settings.socialTouched
          ? { socialMediaId: settings.socialMediaId }
          : {}),
        structuredContent,
        heroFocalX: settings.heroFocalX,
        heroFocalY: settings.heroFocalY,
        excludeFromSearch: settings.excludeFromSearch,
        translationBlockState: blockState,
        translationFieldState: fieldState
      }
    };
  };
  /** Adopts the server's normalised values for the page being edited. */
  const adoptSavedPage = (saved: Record<string, unknown>) => {
    if (typeof saved.bodyHtml === 'string') draft.bodyHtml = saved.bodyHtml;
    if (saved.translationBlockState)
      blockState = cloneTranslationBlockState(
        saved.translationBlockState as TranslationBlockState
      );
    if (saved.translationFieldState)
      fieldState = cloneTranslationFieldState(
        saved.translationFieldState as TranslationFieldState
      );
    if (saved.structuredContent)
      structuredContent = cloneStructuredContent(
        saved.structuredContent as StructuredContentPayload
      );
  };
  const applySaved = (
    body: Record<string, unknown>,
    info: { current: boolean; published: boolean; pair: boolean }
  ) => {
    savedKind = info.published ? 'published' : 'draft';
    // Publishing by hand cancelled the schedule the panel still shows.
    if (info.published && publication?.schedule) void invalidateAll();
    if (!info.pair) {
      if (info.current) adoptSavedPage(body);
      return;
    }
    const savedSource = recordOf(body.source);
    const submitted = pairSubmission;
    pairSubmission = null;
    if (submitted) {
      // The saved source becomes the baseline, so later source edits make
      // the next save a pair save again.
      const sourceValues = {
        ...submitted.source,
        bodyHtml:
          typeof savedSource.bodyHtml === 'string'
            ? savedSource.bodyHtml
            : submitted.source.bodyHtml
      };
      sourceBaseline = JSON.stringify(sourceValues);
      sourceStructuredBaseline = savedSource.structuredContent
        ? JSON.stringify(savedSource.structuredContent)
        : submitted.structuredContent;
      if (info.current) {
        Object.assign(sourceDraft, sourceValues);
        if (savedSource.structuredContent)
          sourceStructuredContent = cloneStructuredContent(
            savedSource.structuredContent as StructuredContentPayload
          );
      }
    }
    if (info.current) adoptSavedPage(recordOf(body.target));
    notice = serverMessage(body);
  };
  const applyUnpublished = (body: Record<string, unknown>) => {
    savedKind = 'draft';
    if (publication?.schedule) void invalidateAll();
    notice = serverMessage(body) || t('unpublishedFallback');
  };

  const pageGroupId = untrack(() => (source ? page.pageGroupId : undefined));
  const session = createDraftSession<Record<string, unknown>, PagePairPayload>({
    transport: createAdminFormTransport({
      form: () => formElement,
      ...(pageGroupId === undefined ? {} : { pageGroupId })
    }),
    // A refused form keeps the version it was based on, so the next save
    // cannot pass the version check by borrowing the server's newer one.
    lockVersion: untrack(
      () => nativeResult?.submittedLockVersion ?? page.lockVersion
    ),
    sourceLockVersion: untrack(() => source?.lockVersion ?? 1),
    isLive: untrack(() => Boolean(page.isLive)),
    hasUnpublishedChanges: untrack(() => Boolean(page.hasUnpublishedChanges)),
    ...(nativeResult ? { initial: nativeResult } : {}),
    // The form adds its own controls; the draft's values come from the
    // editor, as a translation section may be collapsed or filtered.
    payload: () => ({ ...draft, ...mediaFields() }),
    pairChanged: () => Boolean(source) && sourceDraftDirty,
    pairPayload,
    applySaved,
    applyUnpublished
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
  const mayPublish = $derived(canPublish ?? isAdmin);
  const canUnpublish = $derived(
    mayPublish &&
      session.isLive &&
      !session.unsavedChanges &&
      !session.busy &&
      !session.conflict
  );
  const fieldInvalid = (key: string) =>
    session.issues.fields[key]?.length ? true : undefined;
  const fieldDescribedBy = (key: string) =>
    session.issues.fields[key]?.length ? `${key}-issues` : undefined;
  const changed = () => {
    if (session.disposed) return;
    notice = '';
    session.markChanged();
  };
  const workspaceChanged = (change: {
    sourceDraft: typeof sourceDraft;
    draft: typeof draft;
    blockState: TranslationBlockState;
    fieldState: TranslationFieldState;
    sourceStructuredContent: StructuredContentPayload;
    structuredContent: StructuredContentPayload;
  }) => {
    Object.assign(sourceDraft, change.sourceDraft);
    Object.assign(draft, change.draft);
    blockState = change.blockState;
    fieldState = change.fieldState;
    sourceStructuredContent = change.sourceStructuredContent;
    structuredContent = change.structuredContent;
    changed();
  };
  const publicationReviewDecision = (
    publishesTarget: boolean
  ): ReviewDecision | null =>
    publishesTarget
      ? reviewDecisionFor(
          translationReviewPending,
          translationReviewPolicy,
          window
        )
      : '';
  const saveDraft = () => {
    if (actionsDisabled) return;
    notice = '';
    session.save();
  };
  const publishPage = (intent?: PairIntent) => {
    if (actionsDisabled) return;
    const decision = publicationReviewDecision(intent !== 'publish-source');
    if (decision === null) return;
    notice = '';
    session.publish({
      ...(intent === undefined ? {} : { intent }),
      reviewDecision: decision
    });
  };
  const unpublishPage = () => {
    if (
      !canUnpublish ||
      !window.confirm(
        t('unpublishConfirm', { language: localeName, title: page.h1 })
      )
    )
      return;
    notice = '';
    session.unpublish();
  };
  /** The submit buttons and implicit submission go through the session. */
  const submitPageForm = (event: SubmitEvent) => {
    // A form inside a dialog, such as the media library's search, submits
    // itself; its event only bubbles through this one.
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    const submitter = event.submitter;
    if (
      submitter instanceof HTMLButtonElement &&
      submitter.value === 'unpublish'
    )
      unpublishPage();
    else saveDraft();
  };
  const loadNewerVersion = () => {
    if (session.unsavedChanges && !window.confirm(te('discardAndLoad'))) return;
    session.loadNewer();
  };
  const issueSideLabels = $derived({
    source: source
      ? t('originalSide', { language: format.languageName(source.locale) })
      : '',
    target: t('translationSide', { language: localeName })
  });
  const fieldRendered: Record<string, () => boolean> = {
    h1: () => headingEnabled,
    introduction: () => introductionEnabled,
    bodyHtml: () => bodyEnabled,
    heroAlt: () => heroEnabled,
    seoTitle: () => seoEnabled,
    metaDescription: () => seoEnabled,
    socialTitle: () => seoEnabled,
    socialDescription: () => seoEnabled,
    socialImageAlt: () => seoEnabled,
    structuredContent: () => editorSurfaces.length > 0
  };
  // The translation workspace lays out both pages itself and does not mark
  // its fields yet, so its issues are listed without a link.
  const issueFocusable = (target: string) =>
    !(source && translationMode) &&
    (fieldRendered[target.split(/[.[]/, 1)[0]]?.() ?? false);
  const focusIssue = (target: string) => {
    focusEditorField(formElement, target);
  };
</script>

{#snippet fieldIssues(key: string)}
  {#if session.issues.codedFields[key]?.length}
    <div class="field-issues" id={`${key}-issues`}>
      {#each session.issues.codedFields[key] as issue, index (index)}<p>
          {serverText(withFieldLabel(issue, defaultLabel))}
        </p>{/each}
    </div>
  {:else if session.issues.fields[key]?.length}
    <div class="field-issues" id={`${key}-issues`}>
      {#each session.issues.fields[key] as message, index (index)}<p>
          {message}
        </p>{/each}
    </div>
  {/if}
{/snippet}

<TargetLocaleSelector
  {page}
  {alternates}
  {locales}
  {primaryLocale}
  dirty={session.unsavedChanges}
/>
<form
  class={[
    'page-editor',
    { 'page-editor-pair': Boolean(source && sourceDraftDirty) }
  ]}
  method="POST"
  action={`/admin/edit/${page.locale}/${page.slug || '_home'}?/save`}
  novalidate={hydrated}
  bind:this={formElement}
  oninput={(event) => {
    // A dialog's own fields, such as the media library's search, change
    // nothing until the dialog reports a choice.
    if (event.target instanceof Element && event.target.closest('dialog'))
      return;
    changed();
  }}
  onsubmit={submitPageForm}
>
  <header class="editor-heading">
    <div>
      <p class="plain-label">
        {format.languageName(page.locale, 'standalone')}
      </p>
      <h1>{t('editTitle', { title: page.h1 })}</h1>
      <p class="publication-state">
        {session.isLive
          ? session.hasUnpublishedChanges
            ? t('liveWithDraftChanges')
            : t('live')
          : t('notPublished')}
      </p>
      {#if source}<p
          class={`translation-workflow-state translation-${page.translationStatus}`}
        >
          {t(
            translationStatusText[page.translationStatus]
          )}{#if page.sourceRevisionNumber}&nbsp;· {t('originalVersion', {
              number: page.sourceRevisionNumber
            })}{/if}
        </p>{/if}
      <div class="save-status-row">
        <p class="save-status" aria-live="polite">
          {#if session.pending === 'publish'}<Cloud aria-hidden="true" />{t(
              'publishing'
            )}{:else if session.pending === 'unpublish'}<Cloud
              aria-hidden="true"
            />{t('unpublishing')}{:else if session.pending === 'save'}<Cloud
              aria-hidden="true"
            />{t('savingDraft')}{:else if session.status === 'saved'}<Check
              aria-hidden="true"
            />{savedLabel}{:else if session.status === 'dirty'}{common(
              'unsavedChanges'
            )}{:else if session.status === 'conflict'}<TriangleAlert
              aria-hidden="true"
            />{t(
              'conflictStatus'
            )}{:else if session.status === 'error'}<TriangleAlert
              aria-hidden="true"
            />{session.message || t('couldNotSave')}{:else}{t('savedIdle')}{/if}
        </p>
        {#if session.canRetry}<button
            class="text-button"
            type="button"
            onclick={() => session.retry()}
          >
            <RotateCw aria-hidden="true" />{common('retry')}
          </button>{/if}
      </div>
    </div>
    <div class="editor-actions">
      {#if source}<button
          class="icon-action"
          type="button"
          onclick={() => (translationMode = !translationMode)}
        >
          {#if translationMode}<FilePenLine aria-hidden="true" /><span
              class="cms-tip"
            >
              {t('standardEditor')}
            </span>{:else}<Columns2 aria-hidden="true" /><span class="cms-tip">
              {t('translationView')}
            </span>{/if}
        </button>{:else if translationTarget}<a
          class="icon-action"
          href={cmsPath(
            `/admin/edit/${translationTarget.locale}/${translationTarget.slug || '_home'}?translation=1`
          )}
        >
          <Columns2 aria-hidden="true" /><span class="cms-tip">
            {t('translateReview')}
          </span>
        </a>{/if}
      <!-- The draft as visitors will see it, in the site's own layout. -->
      <a
        class="icon-action"
        href={cmsPath(`${localizedPath(page)}?edit=1&preview=1`)}
        data-sveltekit-reload
      >
        <Eye aria-hidden="true" /><span class="cms-tip">{t('preview')}</span>
      </a>
      {#if isAdmin}<a
          class="icon-action"
          href={cmsPath(`/admin/revisions/${page.id}`)}
        >
          <History aria-hidden="true" /><span class="cms-tip">
            {t('history')}
          </span>
        </a>{/if}
      {#if source && sourceDraftDirty}
        <button
          class="button-secondary"
          type="submit"
          name="intent"
          value="save"
          disabled={actionsDisabled}
        >
          {t('saveBothDrafts')}
        </button>
        {#if mayPublish}<button
            class="button-secondary"
            type="button"
            onclick={() => publishPage('publish-source')}
            disabled={actionsDisabled}
          >
            <Send aria-hidden="true" />{t('publishOriginal')}
          </button><button
            class="button-secondary"
            type="button"
            onclick={() => publishPage('publish-target')}
            disabled={actionsDisabled}
          >
            <Send aria-hidden="true" />{t('publishTranslation')}
          </button><button
            class="button-primary"
            type="button"
            onclick={() => publishPage('publish-both')}
            disabled={actionsDisabled}
          >
            <Send aria-hidden="true" />{t('publishBoth')}
          </button>{/if}
      {:else}
        <button
          class="button-secondary"
          type="submit"
          name="intent"
          value="save"
          disabled={actionsDisabled}
        >
          {t('saveDraft')}
        </button>{#if mayPublish}<button
            class="button-primary"
            type="button"
            onclick={() => publishPage()}
            disabled={actionsDisabled}
          >
            <Send aria-hidden="true" />{t('publish')}
          </button>{/if}
      {/if}
      {#if mayPublish && session.isLive}
        <button
          class="button-danger"
          type="submit"
          name="intent"
          value="unpublish"
          formaction="?/unpublish"
          disabled={!canUnpublish}
          aria-describedby="unpublish-help"
        >
          {t('unpublishToDraft')}
        </button>
        {#if isAdmin}<a class="text-button" href={cmsPath('/admin/navigation')}>
            {t('reviewNavigation')}
          </a>{/if}
      {/if}
    </div>
  </header>
  <!-- Kept in the page while empty so that a new notice is announced. -->
  <div class={notice ? 'warning-summary' : undefined} role="status">
    {notice}
  </div>
  {#if mayPublish && session.isLive}
    <p id="unpublish-help" class="field-help">
      {t('unpublishHelp', { language: localeName })}
    </p>
  {/if}

  {#if session.conflict}
    <DraftConflictNotice
      canOverwrite={session.canOverwrite}
      unpublish={session.conflict.request === 'unpublish'}
      busy={session.busy}
      onload={loadNewerVersion}
      onoverwrite={() => session.overwrite()}
    />
  {/if}
  {#if session.publishIssues.blockers.length}
    <EditorIssueSummary
      heading={te('publishingBlocked')}
      issues={session.publishIssues.blockers}
      warnings={session.publishIssues.warnings}
      codedWarnings={session.publishIssues.codedWarnings}
      sideLabels={issueSideLabels}
      onfocus={focusIssue}
      canFocus={issueFocusable}
    />
  {/if}
  {#if session.draftIssues.blockers.length}
    <EditorIssueSummary
      heading={te('latestChangesNotSaved')}
      issues={session.draftIssues.blockers}
      sideLabels={issueSideLabels}
      onfocus={focusIssue}
      canFocus={issueFocusable}
    />
  {/if}
  <RemovedMarkupNotice {session} sideLabels={issueSideLabels} />
  <input type="hidden" name="lockVersion" value={session.lockVersion} />
  <input type="hidden" name="pageId" value={page.id} />

  {#if moduleNotice}
    <section
      class="module-settings-notice"
      aria-labelledby="module-settings-notice-heading"
    >
      <Info aria-hidden="true" />
      <div>
        <h2 id="module-settings-notice-heading">{moduleNotice.heading}</h2>
        <p>{moduleNotice.description}</p>
      </div>
      {#if moduleNotice.href.startsWith('/') && !moduleNotice.href.startsWith('//')}
        <a class="button-secondary" href={cmsPath(moduleNotice.href)}>
          {moduleNotice.label}
          <ExternalLink aria-hidden="true" />
        </a>
      {:else}
        <a class="button-secondary" href={moduleNotice.href} rel="external">
          {moduleNotice.label}
          <ExternalLink aria-hidden="true" />
        </a>
      {/if}
    </section>
  {/if}

  {#if source && translationMode}
    <TranslationWorkspace
      {source}
      target={page}
      initialDraft={draft}
      initialSourceDraft={sourceDraft}
      initialBlockState={blockState}
      initialFieldState={fieldState}
      initialStructuredContent={structuredContent}
      initialSourceStructuredContent={sourceStructuredContent}
      editableSurfaces={editorSurfaces}
      {editorProfile}
      surface="admin"
      editorRole={isAdmin ? 'admin' : 'editor'}
      initialEditBoth={editBothPages}
      {locales}
      dynamicBlock={pageDynamicBlock}
      {dataBlocks}
      onmodechange={(enabled) => (editBothPages = enabled)}
      onchange={workspaceChanged}
    />
    {#if heroEnabled || seoEnabled}
      <div class="translation-page-controls">
        {#if heroEnabled}
          <section class="editor-panel">
            <h2>{t('sharedImageControls')}</h2>
            <p class="field-help">
              {t('sharedImageControlsHelp')}
            </p>
            <label class="check-field">
              <input
                type="checkbox"
                name="heroDecorative"
                value="true"
                bind:checked={settings.heroDecorative}
              />
              <span>{tp('decorativeOnly')}</span>
            </label>
            <div class="field">
              <label for="heroFocalX">{tp('keepInViewAcross')}</label>
              <input
                id="heroFocalX"
                name="heroFocalX"
                type="range"
                min="0"
                max="100"
                bind:value={settings.heroFocalX}
              />
            </div>
            <div class="field">
              <label for="heroFocalY">{tp('keepInViewDown')}</label>
              <input
                id="heroFocalY"
                name="heroFocalY"
                type="range"
                min="0"
                max="100"
                bind:value={settings.heroFocalY}
              />
            </div>
          </section>
        {/if}
        {#if seoEnabled}
          <section class="editor-panel">
            <h2>{t('searchVisibility')}</h2>
            <label class="check-field">
              <input
                type="checkbox"
                name="excludeFromSearch"
                value="true"
                bind:checked={settings.excludeFromSearch}
              />
              <span>{tp('excludeFromSearch')}</span>
            </label>
            <div class="search-preview">
              <span>{tp('searchResultPreview')}</span>
              <strong>{draft.seoTitle || draft.h1}</strong>
              <p>{draft.metaDescription || draft.introduction}</p>
            </div>
          </section>
        {/if}
      </div>
    {/if}
  {:else}
    <div class="editor-grid">
      {#if headingEnabled || introductionEnabled || bodyEnabled || editorSurfaces.length}
        <section class="editor-panel editor-main-fields">
          <h2>{te('pageContent')}</h2>
          {#if headingEnabled}
            <div class="field" data-editor-field="h1">
              <label for="h1">{te('pageHeading')}</label>
              {@render fieldIssues('h1')}
              <input
                id="h1"
                name="h1"
                bind:value={draft.h1}
                required
                maxlength="255"
                aria-invalid={fieldInvalid('h1')}
                aria-describedby={fieldDescribedBy('h1')}
              />
            </div>
          {/if}
          {#if introductionEnabled}
            <div class="field" data-editor-field="introduction">
              <label for="introduction">{te('introduction')}</label>
              {@render fieldIssues('introduction')}
              <textarea
                id="introduction"
                name="introduction"
                rows="4"
                bind:value={draft.introduction}
                required
                aria-invalid={fieldInvalid('introduction')}
                aria-describedby={fieldDescribedBy('introduction')}></textarea>
            </div>
          {/if}
          {#if bodyEnabled}
            <div class="field" data-editor-field="bodyHtml">
              <span class="field-label">{t('bodyBlocks')}</span>
              <p class="field-help">
                {t('bodyBlocksHelp')}
              </p>
              {@render fieldIssues('bodyHtml')}
              <RichTextEditor
                value={draft.bodyHtml}
                locale={page.locale}
                dynamicBlock={pageDynamicBlock}
                {dataBlocks}
                allowedBlocks={editorProfile.allowedBlocks}
                ariaDescribedBy={fieldDescribedBy('bodyHtml')}
                translationBlockState={blockState}
                onchange={(html) => (draft.bodyHtml = html)}
              />
            </div>
          {/if}
          {#if editorSurfaces.length}
            <div class="field" data-editor-field="structuredContent">
              <span class="field-label">{t('structuredHeading')}</span>
              <p class="field-help">
                {t('structuredHelp')}
              </p>
              {@render fieldIssues('structuredContent')}
              <StructuredSurfaceEditor
                surfaces={editorSurfaces}
                value={structuredContent}
                issues={session.issues.structured}
                role={isAdmin ? 'admin' : 'editor'}
                locale={page.locale}
                sourceLocale={primaryLocale}
                {locales}
                onchange={(next) => {
                  structuredContent = next;
                  changed();
                }}
              />
            </div>
          {/if}
        </section>
      {/if}
      {#if heroEnabled || seoEnabled}
        <aside class="editor-side-panels">
          {#if heroEnabled}
            <section class="editor-panel" aria-labelledby="hero-panel-title">
              <h2 id="hero-panel-title">{tp('heroImage')}</h2>
              <HeroPanel
                value={heroValue}
                issues={panelIssues}
                fallbacks={panelFallbacks}
                media={panelMedia}
                onchange={changeHero}
              />
            </section>
          {/if}
          {#if seoEnabled}
            <section class="editor-panel" aria-labelledby="search-panel-title">
              <h2 id="search-panel-title">{te('searchResults')}</h2>
              <SearchPanel
                value={searchValue}
                issues={panelIssues}
                fallbacks={panelFallbacks}
                address={page.href ?? localizedPath(page)}
                onchange={changeSearch}
              />
            </section>
            <section class="editor-panel" aria-labelledby="sharing-panel-title">
              <h2 id="sharing-panel-title">{te('whenShared')}</h2>
              <SharingPanel
                value={sharingValue}
                issues={panelIssues}
                fallbacks={panelFallbacks}
                heroSrc={settings.heroSrc}
                media={panelMedia}
                onchange={changeSharing}
              />
            </section>
          {/if}
        </aside>
      {/if}
    </div>
  {/if}
  {#if !headingEnabled}
    <input type="hidden" name="h1" value={draft.h1} />
  {/if}
  {#if !introductionEnabled}
    <input type="hidden" name="introduction" value={draft.introduction} />
  {/if}
  {#if !bodyEnabled}
    <input type="hidden" name="bodyHtml" value={draft.bodyHtml} />
  {/if}
  {#if !heroEnabled}
    <input type="hidden" name="heroVariant" value={draft.heroVariant} />
    <input type="hidden" name="heroAlt" value={draft.heroAlt} />
    {#if settings.heroDecorative}
      <input type="hidden" name="heroDecorative" value="true" />
    {/if}
    <input type="hidden" name="heroFocalX" value={settings.heroFocalX} />
    <input type="hidden" name="heroFocalY" value={settings.heroFocalY} />
  {/if}
  {#if !seoEnabled}
    <input type="hidden" name="seoTitle" value={draft.seoTitle} />
    <input type="hidden" name="metaDescription" value={draft.metaDescription} />
    <input type="hidden" name="socialTitle" value={draft.socialTitle} />
    <input
      type="hidden"
      name="socialDescription"
      value={draft.socialDescription}
    />
    <input type="hidden" name="socialImageAlt" value={draft.socialImageAlt} />
    {#if settings.excludeFromSearch}
      <input type="hidden" name="excludeFromSearch" value="true" />
    {/if}
  {/if}
  {#if editorSurfaces.length || !structuredContentEnabled}
    <input
      type="hidden"
      name="structuredContent"
      value={JSON.stringify(structuredContent)}
    />
  {/if}
</form>

{#if publication}
  <PagePublicationPanel
    {page}
    {publication}
    lockVersion={session.lockVersion}
    unsaved={session.unsavedChanges || session.busy}
    isLive={session.isLive}
    canPublish={mayPublish}
    translationReview={source
      ? { pending: translationReviewPending, policy: translationReviewPolicy }
      : undefined}
    form={publicationForm}
    {moved}
  />
{/if}
