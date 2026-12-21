<script lang="ts">
  import { cmsPath } from '../../kit-compat';
  import {
    ArrowDown,
    ArrowUp,
    Check,
    Copy,
    ExternalLink,
    Image as ImageIcon,
    Pencil,
    Plus,
    RotateCcw,
    Trash2,
    Users
  } from '@lucide/svelte';
  import { tick, untrack } from 'svelte';
  import {
    pageField,
    pageTextField,
    type PageFieldId
  } from '@carlinacms/core/page-fields';
  import type { BlockDefinition } from '@carlinacms/core/cms-registry';
  import { isDataBlock } from '@carlinacms/core/data-blocks';
  import type {
    PageContent,
    SiteLocale,
    TranslationBlockState,
    TranslationFieldState,
    TranslationUnitStatus
  } from '@carlinacms/core/content-types';
  import type {
    EditableSurfaceDefinition,
    StructuredContentPayload
  } from '@carlinacms/core/editable-surfaces';
  import {
    defaultPageEditorProfile,
    pageEditorFieldEnabled,
    type PageEditorFieldId,
    type PageEditorSurface,
    type ResolvedPageEditorProfile
  } from '@carlinacms/core/page-editor-profile';
  import {
    cloneTranslationBlockState,
    cloneTranslationFieldState
  } from '@carlinacms/sveltekit/editor/translation-state';
  import { createEditorId } from '@carlinacms/sveltekit/editor/id';
  import {
    cloneStructuredContent,
    type StructuredEditorRole
  } from '@carlinacms/sveltekit/editor/structured-surfaces';
  import {
    assembleTranslationBlocks,
    parseTranslationBlocks,
    replaceTranslationBlockId,
    type TranslationHtmlBlock
  } from '@carlinacms/sveltekit/editor/translation-units';
  import {
    BLOCK_PALETTE_MIME,
    localizeManagedBlock,
    managedKindFromBlockHtml,
    managedKindFromPaletteKind,
    paletteBlockTemplate,
    paletteElements,
    type PaletteBlockKind,
    type PaletteScope
  } from '@carlinacms/sveltekit/editor/block-catalog';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import ElementPalette from './ElementPalette.svelte';
  import RichTextEditor from './RichTextEditor.svelte';
  import StructuredTranslationWorkspace from './StructuredTranslationWorkspace.svelte';
  import { fallbackLocaleMessages } from '@carlinacms/sveltekit/i18n/messages';
  import { translationText } from './translation.text';

  const t = useInterfaceText(translationText);
  const format = useInterfaceFormat();
  const uid = $props.id();

  type LegacyTranslationField =
    | 'h1'
    | 'introduction'
    | 'heroVariant'
    | 'heroAlt'
    | 'seoTitle'
    | 'metaDescription'
    | 'socialTitle'
    | 'socialDescription'
    | 'socialImageAlt';
  type Draft = Record<LegacyTranslationField, string> & {
    bodyHtml: string;
  };
  type DynamicBlock = {
    kind: string;
    label: string;
    description?: string;
    adminPath?: string;
    translationGuidance?: string;
  };
  type FieldDefinition = {
    key: LegacyTranslationField;
    label: string;
    multiline?: boolean;
    max: number;
    options?: Array<{ value: string; label: string }>;
  };
  type Change = {
    sourceDraft: Draft;
    draft: Draft;
    blockState: TranslationBlockState;
    fieldState: TranslationFieldState;
    sourceStructuredContent: StructuredContentPayload;
    structuredContent: StructuredContentPayload;
  };
  type HeroPreview = {
    src?: string;
    alt: string;
    decorative: boolean;
    focalX: number;
    focalY: number;
  };

  /* eslint-disable prefer-const -- Read-only and writable bindable props share one reactive declaration. */
  let {
    source,
    target,
    initialDraft,
    initialSourceDraft,
    initialBlockState,
    initialFieldState,
    dynamicBlock,
    dataBlocks,
    initialStructuredContent,
    initialSourceStructuredContent,
    editableSurfaces = [],
    editorRole = 'editor',
    editorProfile = defaultPageEditorProfile,
    surface = 'admin',
    heroPreview,
    onedithero,
    locales = [],
    initialEditBoth = true,
    paletteOpen = $bindable(false),
    onmodechange,
    onchange
  }: {
    source: PageContent;
    target: PageContent;
    initialDraft: Draft;
    initialSourceDraft?: Draft;
    initialBlockState?: TranslationBlockState;
    initialFieldState?: TranslationFieldState;
    initialStructuredContent?: StructuredContentPayload;
    initialSourceStructuredContent?: StructuredContentPayload;
    editableSurfaces?: readonly EditableSurfaceDefinition[];
    editorRole?: StructuredEditorRole;
    editorProfile?: ResolvedPageEditorProfile;
    surface?: PageEditorSurface;
    dynamicBlock?: DynamicBlock;
    /** The site's data blocks, so their forms open from a translation unit. */
    dataBlocks?: readonly BlockDefinition[];
    heroPreview?: HeroPreview;
    onedithero?: () => void;
    locales?: SiteLocale[];
    initialEditBoth?: boolean;
    paletteOpen?: boolean;
    onmodechange?: (enabled: boolean) => void;
    onchange: (change: Change) => void;
  } = $props();
  /* eslint-enable prefer-const */

  // Limits come from the one definition both editors use; the labels are
  // engine-owned, so each is a whole message in translation.text.ts.
  const textField = (
    id: LegacyTranslationField & PageFieldId,
    label: string
  ): FieldDefinition => {
    const field = pageTextField(id);
    return {
      key: id,
      label,
      multiline: field.multiline,
      max: field.maxLength
    };
  };
  /** The hero's fields, named for the hero beside the page's other fields. */
  const heroField = (id: 'heroVariant' | 'heroAlt'): FieldDefinition => {
    const field = pageField(id);
    return field.kind === 'choice'
      ? {
          key: id,
          label: t('heroLayout'),
          max: 32,
          options: field.options.map(({ value, label }) => ({
            value,
            label:
              value === 'overlay'
                ? t('heroLayoutBehind')
                : value === 'split'
                  ? t('heroLayoutBeside')
                  : label
          }))
        }
      : textField(id, t('heroImageDescription'));
  };
  const fieldDefinitions = $derived<FieldDefinition[]>([
    { key: 'h1', label: t('pageHeading'), max: 255 },
    {
      key: 'introduction',
      label: t('introduction'),
      multiline: true,
      max: 1000
    },
    ...(['heroVariant', 'heroAlt'] as const).map(heroField),
    ...(
      [
        ['seoTitle', 'titleInSearchResults'],
        ['metaDescription', 'descriptionInSearchResults'],
        ['socialTitle', 'titleWhenShared'],
        ['socialDescription', 'descriptionWhenShared'],
        ['socialImageAlt', 'sharedImageDescription']
      ] as const
    ).map(([id, key]) => textField(id, t(key)))
  ]);
  const enabled = (field: PageEditorFieldId) =>
    pageEditorFieldEnabled(editorProfile, field, surface);
  const heroEnabled = $derived(enabled('hero'));
  const bodyEnabled = $derived(enabled('body'));
  const structuredContentEnabled = $derived(enabled('structuredContent'));
  const editorSurfaces = $derived(
    structuredContentEnabled ? editableSurfaces : []
  );
  const fieldSections = $derived(
    (
      [
        {
          id: 'page' as const,
          title: t('pageSectionTitle'),
          description: t('pageSectionDescription'),
          fields: fieldDefinitions.filter((field) =>
            field.key === 'h1'
              ? enabled('heading')
              : field.key === 'introduction'
                ? enabled('introduction')
                : enabled('hero')
          )
        },
        {
          id: 'seo' as const,
          title: t('searchSectionTitle'),
          description: t('searchSectionDescription'),
          fields: enabled('seo') ? fieldDefinitions.slice(4) : []
        }
      ] satisfies Array<{
        id: 'page' | 'seo';
        title: string;
        description: string;
        fields: FieldDefinition[];
      }>
    ).filter(
      (section) =>
        section.fields.length || (section.id === 'page' && heroEnabled)
    )
  );
  const sourceSeed: Draft = untrack(
    () =>
      initialSourceDraft ?? {
        h1: source.h1,
        introduction: source.introduction,
        bodyHtml: source.bodyHtml,
        heroVariant: source.heroVariant ?? 'split',
        heroAlt: source.heroAlt ?? '',
        seoTitle: source.seo.title,
        metaDescription: source.seo.description,
        socialTitle: source.seo.socialTitle ?? '',
        socialDescription: source.seo.socialDescription ?? '',
        socialImageAlt: source.seo.socialImageAlt
      }
  );

  const sourceDraft = $state<Draft>({ ...sourceSeed });
  // props seed an independently editable workspace
  // svelte-ignore state_referenced_locally
  const draft = $state<Draft>({ ...initialDraft });
  // props seed an independently editable workspace
  // svelte-ignore state_referenced_locally
  const blockState = $state<TranslationBlockState>(
    cloneTranslationBlockState(initialBlockState)
  );
  // props seed an independently editable workspace
  // svelte-ignore state_referenced_locally
  let fieldState = $state<TranslationFieldState>(
    cloneTranslationFieldState(initialFieldState)
  );
  // props seed independent structured drafts
  // svelte-ignore state_referenced_locally
  let structuredContent = $state<StructuredContentPayload>(
    cloneStructuredContent(initialStructuredContent ?? target.structuredContent)
  );
  // props seed independent structured drafts
  // svelte-ignore state_referenced_locally
  let sourceStructuredContent = $state<StructuredContentPayload>(
    cloneStructuredContent(
      initialSourceStructuredContent ?? source.structuredContent
    )
  );

  let sourceBlocks = $state<TranslationHtmlBlock[]>(
    parseTranslationBlocks(sourceSeed.bodyHtml)
  );
  // props seed independently ordered block arrays
  // svelte-ignore state_referenced_locally
  let targetBlocks = $state<TranslationHtmlBlock[]>(
    parseTranslationBlocks(initialDraft.bodyHtml)
  );
  let needsAttentionOnly = $state(false);
  // mode belongs to the loaded workspace
  // svelte-ignore state_referenced_locally
  let editBoth = $state(initialEditBoth);
  let paletteScope = $state<PaletteScope>(
    untrack(() => (initialEditBoth ? 'both' : 'target'))
  );
  let draggingPaletteKind = $state<PaletteBlockKind | null>(null);
  let bodySectionOpen = $state(false);
  const openFieldSections = $state<Record<string, boolean>>({});
  let pendingBlockDialog = $state<{
    side: 'source' | 'target';
    id: string;
    sourceId?: string;
    targetId?: string;
  } | null>(null);
  // The page kind's allowed blocks narrow this palette as they do the
  // per-block editors, and its data blocks are offered here too.
  const availableDynamicBlocks = $derived([
    ...(dynamicBlock ? [dynamicBlock] : []),
    ...(dataBlocks ?? []).filter(isDataBlock)
  ]);
  const availablePaletteElements = $derived(
    paletteElements(availableDynamicBlocks, editorProfile.allowedBlocks)
  );
  const opensBlockDialog = (kind: string) =>
    ['highlight', 'quoteCard', 'figure', 'gallery'].includes(kind) ||
    kind.startsWith('data:');
  const mappedTargetBySource = $derived(
    new Map(
      Object.entries(blockState).map(([targetId, state]) => [
        state.sourceBlockId,
        targetId
      ])
    )
  );
  const mappedSourceByTarget = $derived(
    new Map(
      Object.entries(blockState).map(([targetId, state]) => [
        targetId,
        state.sourceBlockId
      ])
    )
  );
  const sourceById = $derived(
    new Map(sourceBlocks.map((block) => [block.id, block]))
  );
  const targetHero = $derived(
    heroPreview ?? {
      src: target.hero,
      alt: target.heroAlt ?? '',
      decorative: Boolean(target.heroDecorative),
      focalX: target.heroFocalX ?? 50,
      focalY: target.heroFocalY ?? 50
    }
  );
  // Languages are named in the interface language; a site's own name is
  // the fallback for a language the browser cannot name.
  const localeName = (
    code: string,
    use: 'inline' | 'standalone' = 'inline'
  ) => {
    const name = format.languageName(code, use);
    return name === code
      ? (locales.find((locale) => locale.code === code)?.nativeName ?? code)
      : name;
  };

  const unitStatus = (status?: TranslationUnitStatus): TranslationUnitStatus =>
    status ?? 'missing';
  const statusKeys = {
    missing: 'statusMissing',
    copied: 'statusCopied',
    translated: 'statusTranslated',
    outdated: 'statusOutOfDate',
    reviewed: 'statusReviewed'
  } as const;
  const statusLabel = (status?: TranslationUnitStatus) =>
    t(statusKeys[unitStatus(status)]);
  const managedLabel = (label?: string) =>
    label ? t('managedLabel', { label }) : t('managedContent');
  const needsAttention = (status?: TranslationUnitStatus) =>
    unitStatus(status) !== 'reviewed';
  const fieldAttentionCount = (fields: FieldDefinition[]) =>
    fields.filter((field) => needsAttention(fieldState[field.key]?.status))
      .length;
  const bodyAttentionCount = $derived(
    sourceBlocks.filter((block) =>
      needsAttention(
        blockState[mappedTargetBySource.get(block.id) ?? '']?.status
      )
    ).length +
      targetBlocks.filter(
        (block) =>
          !blockState[block.id] ||
          !sourceById.has(blockState[block.id]?.sourceBlockId)
      ).length
  );
  $effect(() => {
    if (paletteOpen && bodyEnabled) bodySectionOpen = true;
  });
  const hasManaged = (blocks: TranslationHtmlBlock[], kind: string) =>
    blocks.some((block) => managedKindFromBlockHtml(block.html) === kind);
  const managedDefinition = (kind: string) =>
    availableDynamicBlocks.find((block) => block.kind === kind);
  const disabledPaletteKinds = $derived(
    availablePaletteElements
      .filter((element) => {
        if (!element.managedKind) return false;
        if (paletteScope === 'source')
          return hasManaged(sourceBlocks, element.managedKind);
        if (paletteScope === 'target')
          return hasManaged(targetBlocks, element.managedKind);
        return (
          hasManaged(sourceBlocks, element.managedKind) ||
          hasManaged(targetBlocks, element.managedKind)
        );
      })
      .map((element) => element.kind)
  );
  const blockDisplayLabel = (block: TranslationHtmlBlock) => {
    const managed = managedKindFromBlockHtml(block.html);
    if (managed) {
      return managedLabel(
        availableDynamicBlocks.find((candidate) => candidate.kind === managed)
          ?.label
      );
    }
    if (block.type === 'h2') return t('blockHeading2');
    if (block.type === 'h3') return t('blockHeading3');
    if (block.type === 'ul') return t('blockBulletedList');
    if (block.type === 'ol') return t('blockNumberedList');
    if (/content-highlight/.test(block.html)) return t('blockHighlight');
    if (/quote-card/.test(block.html)) return t('blockQuoteCard');
    if (/content-gallery/.test(block.html)) return t('blockGallery');
    if (block.type === 'blockquote') return t('blockBlockquote');
    if (block.type === 'address') return t('blockAddress');
    if (block.type === 'figure') return t('blockImage');
    return t('paragraphBlock');
  };
  const emit = () => {
    sourceDraft.bodyHtml = assembleTranslationBlocks(sourceBlocks);
    draft.bodyHtml = assembleTranslationBlocks(targetBlocks);
    onchange({
      sourceDraft: { ...sourceDraft },
      draft: { ...draft },
      blockState: cloneTranslationBlockState(blockState),
      fieldState: cloneTranslationFieldState(fieldState),
      sourceStructuredContent: cloneStructuredContent(sourceStructuredContent),
      structuredContent: cloneStructuredContent(structuredContent)
    });
  };
  const structuredChanged = (change: {
    sourceValue: StructuredContentPayload;
    targetValue: StructuredContentPayload;
    fieldState: TranslationFieldState;
  }) => {
    sourceStructuredContent = change.sourceValue;
    structuredContent = change.targetValue;
    fieldState = change.fieldState;
    emit();
  };
  const toggleEditBoth = () => {
    editBoth = !editBoth;
    if (!editBoth) paletteScope = 'target';
    else if (paletteScope === 'target') paletteScope = 'both';
    onmodechange?.(editBoth);
  };
  const updateSourceField = (key: LegacyTranslationField, value: string) => {
    sourceDraft[key] = value;
    fieldState[key] = {
      ...fieldState[key],
      status: 'outdated',
      acknowledgeSource: false
    };
    emit();
  };
  const updateField = (key: LegacyTranslationField, value: string) => {
    draft[key] = value;
    fieldState[key] = {
      ...fieldState[key],
      status: 'translated',
      acknowledgeSource: true
    };
    emit();
  };
  const copyField = (key: LegacyTranslationField) => {
    draft[key] = sourceDraft[key];
    fieldState[key] = {
      ...fieldState[key],
      status: 'copied',
      acknowledgeSource: true
    };
    emit();
  };
  const reviewField = (key: LegacyTranslationField) => {
    fieldState[key] = {
      ...fieldState[key],
      status: 'reviewed',
      acknowledgeSource: true
    };
    emit();
  };
  const targetBlock = (id?: string) =>
    id ? targetBlocks.find((block) => block.id === id) : undefined;
  const sourceIndex = (id: string) =>
    sourceBlocks.findIndex((block) => block.id === id);
  const targetIndex = (id: string) =>
    targetBlocks.findIndex((block) => block.id === id);
  const createTarget = (sourceBlock: TranslationHtmlBlock) => {
    const id = createEditorId();
    targetBlocks = [
      ...targetBlocks,
      localizeManagedBlock(
        sourceBlock,
        target.locale,
        id,
        availableDynamicBlocks
      )
    ];
    blockState[id] = {
      sourceBlockId: sourceBlock.id,
      status: 'copied',
      acknowledgeSource: true
    };
    emit();
  };
  const copyBlock = (sourceBlock: TranslationHtmlBlock, targetId: string) => {
    const localized = localizeManagedBlock(
      sourceBlock,
      target.locale,
      targetId,
      availableDynamicBlocks
    );
    targetBlocks = targetBlocks.map((block) =>
      block.id === targetId ? localized : block
    );
    blockState[targetId] = {
      ...blockState[targetId],
      sourceBlockId: sourceBlock.id,
      status: 'copied',
      acknowledgeSource: true
    };
    emit();
  };
  const updateSourceBlock = (sourceId: string, html: string) => {
    const parsed = parseTranslationBlocks(html);
    const index = sourceIndex(sourceId);
    if (!parsed.length || index < 0) return;
    const first = {
      ...parsed[0],
      id: sourceId,
      html: replaceTranslationBlockId(parsed[0].html, sourceId)
    };
    const extras = parsed.slice(1).map((block) => {
      const id =
        block.id && block.id !== sourceId ? block.id : createEditorId();
      return { ...block, id, html: replaceTranslationBlockId(block.html, id) };
    });
    sourceBlocks = [
      ...sourceBlocks.slice(0, index),
      first,
      ...extras,
      ...sourceBlocks.slice(index + 1)
    ];
    const targetId = mappedTargetBySource.get(sourceId);
    if (targetId && blockState[targetId])
      blockState[targetId] = {
        ...blockState[targetId],
        status: 'outdated',
        acknowledgeSource: false
      };
    emit();
  };
  const updateBlock = (targetId: string, html: string) => {
    const parsed = parseTranslationBlocks(html);
    const index = targetIndex(targetId);
    if (!parsed.length || index < 0) return;
    const first = {
      ...parsed[0],
      id: targetId,
      html: replaceTranslationBlockId(parsed[0].html, targetId)
    };
    const extras = parsed.slice(1).map((block) => {
      const id =
        block.id && block.id !== targetId ? block.id : createEditorId();
      return { ...block, id, html: replaceTranslationBlockId(block.html, id) };
    });
    targetBlocks = [
      ...targetBlocks.slice(0, index),
      first,
      ...extras,
      ...targetBlocks.slice(index + 1)
    ];
    if (blockState[targetId])
      blockState[targetId] = {
        ...blockState[targetId],
        status: 'translated',
        acknowledgeSource: true
      };
    emit();
  };
  const reviewBlock = (targetId: string) => {
    if (blockState[targetId])
      blockState[targetId] = {
        ...blockState[targetId],
        status: 'reviewed',
        acknowledgeSource: true
      };
    emit();
  };
  const removeSource = (sourceId: string) => {
    sourceBlocks = sourceBlocks.filter((block) => block.id !== sourceId);
    const targetId = mappedTargetBySource.get(sourceId);
    if (targetId && blockState[targetId])
      blockState[targetId] = {
        ...blockState[targetId],
        status: 'outdated',
        acknowledgeSource: false
      };
    emit();
  };
  const removeTarget = (targetId: string) => {
    targetBlocks = targetBlocks.filter((block) => block.id !== targetId);
    delete blockState[targetId];
    emit();
  };
  const keepTargetOnly = (targetId: string) => {
    delete blockState[targetId];
    emit();
  };
  const move = (
    blocks: TranslationHtmlBlock[],
    id: string,
    direction: -1 | 1
  ) => {
    const index = blocks.findIndex((block) => block.id === id);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= blocks.length) return blocks;
    const reordered = [...blocks];
    [reordered[index], reordered[next]] = [reordered[next], reordered[index]];
    return reordered;
  };
  const moveSource = (id: string, direction: -1 | 1) => {
    sourceBlocks = move(sourceBlocks, id, direction);
    emit();
  };
  const moveTarget = (id: string, direction: -1 | 1) => {
    targetBlocks = move(targetBlocks, id, direction);
    emit();
  };
  const insertAt = (
    blocks: TranslationHtmlBlock[],
    index: number,
    block: TranslationHtmlBlock
  ) => [
    ...blocks.slice(0, Math.max(0, index)),
    block,
    ...blocks.slice(Math.max(0, index))
  ];
  const revealInsertedBlock = async (side: 'source' | 'target', id: string) => {
    await tick();
    const cell = document.querySelector<HTMLElement>(
      `[data-translation-drop-side="${side}"][data-block-id="${id}"]`
    );
    const unit = cell?.closest<HTMLElement>('.translation-unit');
    if (!cell || !unit) return;
    unit.scrollIntoView({ behavior: 'smooth', block: 'center' });
    cell.classList.add('translation-new-block');
    window.setTimeout(
      () => cell.classList.remove('translation-new-block'),
      1800
    );
  };
  const counterpartIndex = (side: 'source' | 'target', index: number) => {
    const blocks = side === 'source' ? sourceBlocks : targetBlocks;
    const counterpart = side === 'source' ? targetBlocks : sourceBlocks;
    for (let previous = index - 1; previous >= 0; previous -= 1) {
      const counterpartId =
        side === 'source'
          ? mappedTargetBySource.get(blocks[previous].id)
          : mappedSourceByTarget.get(blocks[previous].id);
      const found = counterpart.findIndex(
        (block) => block.id === counterpartId
      );
      if (found >= 0) return found + 1;
    }
    for (let next = index; next < blocks.length; next += 1) {
      const counterpartId =
        side === 'source'
          ? mappedTargetBySource.get(blocks[next].id)
          : mappedSourceByTarget.get(blocks[next].id);
      const found = counterpart.findIndex(
        (block) => block.id === counterpartId
      );
      if (found >= 0) return found;
    }
    return counterpart.length;
  };
  const insertPaletteElement = (
    kind: PaletteBlockKind,
    anchor?: {
      side: 'source' | 'target';
      blockId?: string;
      counterpartId?: string;
      position: 'above' | 'below';
    }
  ) => {
    const managedKind = managedKindFromPaletteKind(kind);
    if (managedKind && disabledPaletteKinds.includes(kind)) return;
    let sourceInsert = sourceBlocks.length;
    let targetInsert = targetBlocks.length;
    let inserted: { side: 'source' | 'target'; id: string } | undefined;
    if (anchor) {
      const ownBlocks = anchor.side === 'source' ? sourceBlocks : targetBlocks;
      let ownIndex = ownBlocks.findIndex(
        (block) => block.id === anchor.blockId
      );
      if (ownIndex < 0 && anchor.counterpartId) {
        ownIndex =
          anchor.side === 'source'
            ? sourceIndex(anchor.counterpartId)
            : targetIndex(anchor.counterpartId);
      }
      const insertion =
        ownIndex < 0
          ? ownBlocks.length
          : ownIndex + (anchor.position === 'below' ? 1 : 0);
      if (anchor.side === 'source') {
        sourceInsert = insertion;
        targetInsert = counterpartIndex('source', insertion);
      } else {
        targetInsert = insertion;
        sourceInsert = counterpartIndex('target', insertion);
      }
    }
    if (paletteScope === 'source') {
      const sourceBlock = paletteBlockTemplate(
        kind,
        source.locale,
        fallbackLocaleMessages(source.locale).newSource,
        createEditorId(),
        availableDynamicBlocks
      );
      sourceBlocks = insertAt(sourceBlocks, sourceInsert, sourceBlock);
      inserted = { side: 'source', id: sourceBlock.id };
      if (opensBlockDialog(kind))
        pendingBlockDialog = {
          side: 'source',
          id: sourceBlock.id,
          sourceId: sourceBlock.id
        };
    } else if (paletteScope === 'target') {
      const targetBlock = paletteBlockTemplate(
        kind,
        target.locale,
        fallbackLocaleMessages(target.locale).newTarget,
        createEditorId(),
        availableDynamicBlocks
      );
      targetBlocks = insertAt(targetBlocks, targetInsert, targetBlock);
      inserted = { side: 'target', id: targetBlock.id };
      if (opensBlockDialog(kind))
        pendingBlockDialog = {
          side: 'target',
          id: targetBlock.id,
          targetId: targetBlock.id
        };
    } else {
      const sourceBlock = paletteBlockTemplate(
        kind,
        source.locale,
        fallbackLocaleMessages(source.locale).newSource,
        createEditorId(),
        availableDynamicBlocks
      );
      const targetId = createEditorId();
      const targetBlock = localizeManagedBlock(
        sourceBlock,
        target.locale,
        targetId,
        availableDynamicBlocks
      );
      sourceBlocks = insertAt(sourceBlocks, sourceInsert, sourceBlock);
      targetBlocks = insertAt(targetBlocks, targetInsert, targetBlock);
      inserted = {
        side: anchor?.side ?? 'source',
        id: anchor?.side === 'target' ? targetId : sourceBlock.id
      };
      blockState[targetId] = {
        sourceBlockId: sourceBlock.id,
        status: 'copied',
        acknowledgeSource: true
      };
      if (opensBlockDialog(kind)) {
        const side = anchor?.side ?? 'source';
        pendingBlockDialog = {
          side,
          id: side === 'source' ? sourceBlock.id : targetId,
          sourceId: sourceBlock.id,
          targetId
        };
      }
    }
    paletteOpen = false;
    draggingPaletteKind = null;
    clearPaletteDropTargets();
    emit();
    if (inserted) void revealInsertedBlock(inserted.side, inserted.id);
  };
  const finishPendingBlockDialog = (saved: boolean) => {
    const pending = pendingBlockDialog;
    pendingBlockDialog = null;
    if (saved || !pending) return;
    if (pending.sourceId)
      sourceBlocks = sourceBlocks.filter(
        (block) => block.id !== pending.sourceId
      );
    if (pending.targetId) {
      targetBlocks = targetBlocks.filter(
        (block) => block.id !== pending.targetId
      );
      delete blockState[pending.targetId];
    }
    emit();
  };
  const clearPaletteDropTargets = () =>
    document
      .querySelectorAll(
        '.translation-source-value.is-palette-drop-before, .translation-source-value.is-palette-drop-after, .translation-target-value.is-palette-drop-before, .translation-target-value.is-palette-drop-after'
      )
      .forEach((element) =>
        element.classList.remove(
          'is-palette-drop-before',
          'is-palette-drop-after'
        )
      );
  const translationDropCell = (target: Element | null) =>
    target?.closest<HTMLElement>('[data-translation-drop-side]');
  const handlePaletteDragOver = (event: DragEvent) => {
    if (
      !draggingPaletteKind &&
      !event.dataTransfer?.types.includes(BLOCK_PALETTE_MIME)
    )
      return;
    const cell = translationDropCell(event.target as Element | null);
    if (!cell) return;
    const side = cell.dataset.translationDropSide as 'source' | 'target';
    if (
      (paletteScope === 'source' && side !== 'source') ||
      (paletteScope === 'target' && side !== 'target')
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    clearPaletteDropTargets();
    const rect = cell.getBoundingClientRect();
    cell.classList.add(
      event.clientY < rect.top + rect.height / 2
        ? 'is-palette-drop-before'
        : 'is-palette-drop-after'
    );
  };
  const handlePaletteDrop = (event: DragEvent) => {
    const kind =
      draggingPaletteKind ??
      (event.dataTransfer?.getData(BLOCK_PALETTE_MIME) as
        PaletteBlockKind | undefined);
    if (!kind) return;
    const cell = translationDropCell(event.target as Element | null);
    if (!cell) return;
    const side = cell.dataset.translationDropSide as 'source' | 'target';
    if (
      (paletteScope === 'source' && side !== 'source') ||
      (paletteScope === 'target' && side !== 'target')
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    const rect = cell.getBoundingClientRect();
    insertPaletteElement(kind, {
      side,
      blockId: cell.dataset.blockId || undefined,
      counterpartId: cell.dataset.counterpartId || undefined,
      position: event.clientY < rect.top + rect.height / 2 ? 'above' : 'below'
    });
  };
  const palettePointerCell = (x: number, y: number) =>
    translationDropCell(document.elementFromPoint(x, y));
  const validPaletteSide = (side: 'source' | 'target') =>
    !(
      (paletteScope === 'source' && side !== 'source') ||
      (paletteScope === 'target' && side !== 'target')
    );
  const handlePalettePointerMove = (
    _kind: PaletteBlockKind,
    x: number,
    y: number
  ) => {
    clearPaletteDropTargets();
    const cell = palettePointerCell(x, y);
    if (!cell) return;
    const side = cell.dataset.translationDropSide as 'source' | 'target';
    if (!validPaletteSide(side)) return;
    const rect = cell.getBoundingClientRect();
    cell.classList.add(
      y < rect.top + rect.height / 2
        ? 'is-palette-drop-before'
        : 'is-palette-drop-after'
    );
  };
  const handlePalettePointerDrop = (
    kind: PaletteBlockKind,
    x: number,
    y: number
  ) => {
    const cell = palettePointerCell(x, y);
    if (!cell) {
      draggingPaletteKind = null;
      clearPaletteDropTargets();
      return;
    }
    const side = cell.dataset.translationDropSide as 'source' | 'target';
    if (!validPaletteSide(side)) {
      draggingPaletteKind = null;
      clearPaletteDropTargets();
      return;
    }
    const rect = cell.getBoundingClientRect();
    insertPaletteElement(kind, {
      side,
      blockId: cell.dataset.blockId || undefined,
      counterpartId: cell.dataset.counterpartId || undefined,
      position: y < rect.top + rect.height / 2 ? 'above' : 'below'
    });
  };
</script>

<section
  id="translation-workspace"
  class={['translation-workspace', { 'translation-edit-both': editBoth }]}
  aria-labelledby="translation-workspace-title"
  tabindex="-1"
  lang={format.language}
>
  <header class="translation-workspace-heading">
    <div>
      <p class="eyebrow">{t('eyebrow')}</p>
      <h2 id="translation-workspace-title">
        {t('title', {
          original: localeName(source.locale),
          translation: localeName(target.locale)
        })}
      </h2>
      <p>
        {editBoth ? t('editBothDescription') : t('focusedDescription')}
      </p>
    </div>
    <div class="translation-workspace-options">
      <button
        class={editBoth ? 'button-primary' : 'button-secondary'}
        type="button"
        onclick={toggleEditBoth}
      >
        <Pencil aria-hidden="true" />{editBoth
          ? t('editingBothPages')
          : t('editBothPages')}
      </button><label class="check-field">
        <input type="checkbox" bind:checked={needsAttentionOnly} /><span>
          {t('needsAttentionOnly')}
        </span>
      </label>
    </div>
  </header>

  <div class="translation-column-labels" aria-hidden="true">
    <strong>
      {editBoth
        ? t('originalEditableColumn', {
            language: localeName(source.locale)
          })
        : t('originalReadOnlyColumn', {
            language: localeName(source.locale)
          })}
    </strong><strong>
      {t('translationEditableColumn', {
        language: localeName(target.locale)
      })}
    </strong>
  </div>
  <div class="translation-workspace-sections">
    {#each fieldSections as section (section.id)}
      {const attentionCount = $derived(fieldAttentionCount(section.fields))}
      <details
        class="translation-workspace-section"
        open={Boolean(openFieldSections[section.id])}
        ontoggle={(event) =>
          (openFieldSections[section.id] = event.currentTarget.open)}
      >
        <summary>
          <span class="translation-section-summary-copy">
            <strong>{section.title}</strong><small>{section.description}</small>
          </span>
          <span
            class={[
              'translation-section-summary-status',
              { complete: attentionCount === 0 }
            ]}
          >
            {attentionCount === 0
              ? t('allReviewed')
              : t('needAttention', { count: attentionCount })}
          </span>
        </summary>
        {#if openFieldSections[section.id]}
          <div class="translation-workspace-section-content">
            {#if section.id === 'page' && heroEnabled}
              <article class="translation-unit translation-hero-unit">
                <header>
                  <strong>{t('heroImagePreview')}</strong><span
                    class="translation-unit-status"
                  >
                    {t('pageSetting')}
                  </span>
                </header>
                <div class="translation-unit-columns">
                  <div
                    class="translation-source-value translation-hero-preview"
                  >
                    {#if source.hero}<img
                        src={source.hero}
                        alt=""
                        style={`object-position: ${source.heroFocalX ?? 50}% ${source.heroFocalY ?? 50}%`}
                      />{:else}<div class="translation-hero-placeholder">
                        <ImageIcon aria-hidden="true" /><span>
                          {t('noHeroInOriginal')}
                        </span>
                      </div>{/if}
                    <p>
                      <strong>{t('originalLabel')}</strong>
                      {sourceDraft.heroVariant === 'overlay'
                        ? t('textOnImage')
                        : t('textBesideImage')} · {source.heroDecorative
                        ? t('decorativeImage')
                        : sourceDraft.heroAlt || t('noImageDescription')}
                    </p>
                  </div>
                  <div
                    class="translation-target-value translation-hero-preview"
                  >
                    {#if targetHero.src}<img
                        src={targetHero.src}
                        alt=""
                        style={`object-position: ${targetHero.focalX}% ${targetHero.focalY}%`}
                      />{:else}<div class="translation-hero-placeholder">
                        <ImageIcon aria-hidden="true" /><span>
                          {t('noHeroInTranslation')}
                        </span>
                      </div>{/if}
                    <p>
                      <strong>{t('translationLabel')}</strong>
                      {draft.heroVariant === 'overlay'
                        ? t('textOnImage')
                        : t('textBesideImage')} · {targetHero.decorative
                        ? t('decorativeImage')
                        : draft.heroAlt || t('noImageDescription')}
                    </p>
                    {#if onedithero}<div class="translation-unit-actions">
                        <button type="button" onclick={onedithero}>
                          <Pencil aria-hidden="true" />{t(
                            'changeHeroInTranslation'
                          )}
                        </button>
                      </div>{/if}
                  </div>
                </div>
              </article>
            {/if}
            <div class="translation-field-units">
              {#each section.fields as field (field.key)}
                {const state = $derived(fieldState[field.key])}
                {#if !needsAttentionOnly || needsAttention(state?.status)}
                  <article
                    class={`translation-unit translation-unit-${unitStatus(state?.status)}`}
                  >
                    <header>
                      <strong id={`${uid}-${field.key}-label`}>
                        {field.label}
                      </strong>
                      <div class="translation-unit-header-actions">
                        <span class="translation-unit-status">
                          {statusLabel(state?.status)}
                        </span>
                        {#if needsAttention(state?.status)}
                          <button
                            class="translation-review-action"
                            type="button"
                            onclick={() => reviewField(field.key)}
                            aria-label={t('markLabelAsReviewed', {
                              label: field.label
                            })}
                            title={t('markAsReviewed')}
                          >
                            <Check aria-hidden="true" />
                          </button>
                        {/if}
                      </div>
                    </header>
                    <div class="translation-unit-columns">
                      <div class="translation-source-value">
                        <span
                          id={`${uid}-${field.key}-source`}
                          class="visually-hidden"
                        >
                          {t('originalLabel')}
                        </span>
                        {#if editBoth}
                          {#if field.options}<select
                              aria-labelledby={`${uid}-${field.key}-label ${uid}-${field.key}-source`}
                              value={sourceDraft[field.key]}
                              onchange={(event) =>
                                updateSourceField(
                                  field.key,
                                  event.currentTarget.value
                                )}
                            >
                              {#each field.options as option (option.value)}<option
                                  value={option.value}
                                >
                                  {option.label}
                                </option>{/each}
                            </select>{:else if field.multiline}<textarea
                              aria-labelledby={`${uid}-${field.key}-label ${uid}-${field.key}-source`}
                              rows={field.key === 'introduction' ? 4 : 3}
                              maxlength={field.max}
                              required={field.key === 'introduction'}
                              value={sourceDraft[field.key]}
                              oninput={(event) =>
                                updateSourceField(
                                  field.key,
                                  event.currentTarget.value
                                )}></textarea>{:else}<input
                              aria-labelledby={`${uid}-${field.key}-label ${uid}-${field.key}-source`}
                              maxlength={field.max}
                              required={field.key === 'h1'}
                              value={sourceDraft[field.key]}
                              oninput={(event) =>
                                updateSourceField(
                                  field.key,
                                  event.currentTarget.value
                                )}
                            />{/if}
                        {:else}<p>
                            {sourceDraft[field.key] || t('noValueInOriginal')}
                          </p>{/if}
                        {#if state?.status === 'outdated' && state.sourceSnapshot !== undefined}<details>
                            <summary>{t('previousOriginalUsed')}</summary>
                            <p>{state.sourceSnapshot || t('emptyValue')}</p>
                          </details>{/if}
                      </div>
                      <div class="translation-target-value">
                        <span
                          id={`${uid}-${field.key}-target`}
                          class="visually-hidden"
                        >
                          {t('translationLabel')}
                        </span>
                        {#if field.options}<select
                            aria-labelledby={`${uid}-${field.key}-label ${uid}-${field.key}-target`}
                            name={field.key}
                            value={draft[field.key]}
                            onchange={(event) =>
                              updateField(field.key, event.currentTarget.value)}
                          >
                            {#each field.options as option (option.value)}<option
                                value={option.value}
                              >
                                {option.label}
                              </option>{/each}
                          </select>{:else if field.multiline}<textarea
                            aria-labelledby={`${uid}-${field.key}-label ${uid}-${field.key}-target`}
                            name={field.key}
                            rows={field.key === 'introduction' ? 4 : 3}
                            maxlength={field.max}
                            required={field.key === 'introduction'}
                            value={draft[field.key]}
                            oninput={(event) =>
                              updateField(field.key, event.currentTarget.value)}
                          ></textarea>{:else}<input
                            aria-labelledby={`${uid}-${field.key}-label ${uid}-${field.key}-target`}
                            name={field.key}
                            maxlength={field.max}
                            required={field.key === 'h1'}
                            value={draft[field.key]}
                            oninput={(event) =>
                              updateField(field.key, event.currentTarget.value)}
                          />{/if}
                        <div class="translation-unit-actions">
                          <button
                            type="button"
                            onclick={() => copyField(field.key)}
                          >
                            <Copy aria-hidden="true" />{t('copyFromOriginal')}
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                {/if}
              {/each}
            </div>
          </div>
        {/if}
      </details>
    {/each}

    {#if editorSurfaces.length}
      <StructuredTranslationWorkspace
        surfaces={editorSurfaces}
        sourceValue={sourceStructuredContent}
        targetValue={structuredContent}
        {fieldState}
        sourceLocale={source.locale}
        targetLocale={target.locale}
        {locales}
        role={editorRole}
        {editBoth}
        {needsAttentionOnly}
        onchange={structuredChanged}
      />
    {/if}

    {#if bodyEnabled}
      <details
        class="translation-workspace-section"
        bind:open={bodySectionOpen}
      >
        <summary>
          <span class="translation-section-summary-copy">
            <strong>{t('bodyBlocksTitle')}</strong><small>
              {t('bodyBlocksDescription')}
            </small>
          </span>
          <span
            class={[
              'translation-section-summary-status',
              { complete: bodyAttentionCount === 0 }
            ]}
          >
            {bodyAttentionCount === 0
              ? t('allReviewed')
              : t('needAttention', { count: bodyAttentionCount })}
          </span>
        </summary>
        {#if bodySectionOpen}
          <div class="translation-workspace-section-content">
            <div class="translation-body-heading">
              <p>{t('addElementInstruction')}</p>
              <button
                class="translation-palette-inline-trigger button-primary"
                type="button"
                aria-expanded={paletteOpen}
                onclick={() => (paletteOpen = !paletteOpen)}
              >
                <Plus aria-hidden="true" />{t('addElement')}
              </button>
            </div>
            <ElementPalette
              open={paletteOpen}
              elements={availablePaletteElements}
              scope={paletteScope}
              scopes={editBoth ? ['source', 'both', 'target'] : ['target']}
              disabledKinds={disabledPaletteKinds}
              title={t('addToBothPages')}
              onclose={() => {
                paletteOpen = false;
                draggingPaletteKind = null;
                clearPaletteDropTargets();
              }}
              onscopechange={(scope) => (paletteScope = scope)}
              onpick={(kind) => insertPaletteElement(kind)}
              ondragstart={(kind) => (draggingPaletteKind = kind)}
              ondragmove={handlePalettePointerMove}
              ondrop={handlePalettePointerDrop}
              ondragend={() => {
                draggingPaletteKind = null;
                clearPaletteDropTargets();
              }}
            />
            <div
              class="translation-block-units"
              ondragovercapture={handlePaletteDragOver}
              ondropcapture={handlePaletteDrop}
            >
              {#if !sourceBlocks.length && !targetBlocks.length}
                <div class="translation-empty-pair translation-unit-columns">
                  <div
                    class="translation-source-value"
                    data-translation-drop-side="source"
                  >
                    <p>{t('dragFirstOriginal')}</p>
                  </div>
                  <div
                    class="translation-target-value"
                    data-translation-drop-side="target"
                  >
                    <p>{t('dragFirstTranslation')}</p>
                  </div>
                </div>
              {/if}
              {#each sourceBlocks as sourceBlock (sourceBlock.id)}
                {const targetId = $derived(
                  mappedTargetBySource.get(sourceBlock.id)
                )}
                {const pairedTarget = $derived(targetBlock(targetId))}
                {const state = $derived(
                  targetId ? blockState[targetId] : undefined
                )}
                {const sourceManaged = $derived(
                  managedKindFromBlockHtml(sourceBlock.html)
                )}
                {const targetManaged = $derived(
                  pairedTarget
                    ? managedKindFromBlockHtml(pairedTarget.html)
                    : undefined
                )}
                {#if !needsAttentionOnly || needsAttention(state?.status)}
                  <article
                    class={`translation-unit translation-unit-${unitStatus(state?.status)}`}
                  >
                    <header>
                      <strong>{blockDisplayLabel(sourceBlock)}</strong>
                      <div class="translation-unit-header-actions">
                        <span class="translation-unit-status">
                          {statusLabel(state?.status)}
                        </span>
                        {#if targetId && needsAttention(state?.status)}
                          <button
                            class="translation-review-action"
                            type="button"
                            onclick={() => reviewBlock(targetId)}
                            aria-label={t('markLabelAsReviewed', {
                              label: blockDisplayLabel(sourceBlock)
                            })}
                            title={t('markAsReviewed')}
                          >
                            <Check aria-hidden="true" />
                          </button>
                        {/if}
                      </div>
                    </header>
                    <div class="translation-unit-columns">
                      <div
                        class="translation-source-value rendered-content"
                        data-translation-drop-side="source"
                        data-block-id={sourceBlock.id}
                        data-counterpart-id={targetId ?? ''}
                      >
                        <div class="translation-target-order">
                          <strong>
                            {t('originalPosition', {
                              number: sourceIndex(sourceBlock.id) + 1,
                              total: sourceBlocks.length
                            })}
                          </strong>
                          {#if editBoth}<div>
                              <button
                                type="button"
                                onclick={() => moveSource(sourceBlock.id, -1)}
                                disabled={sourceIndex(sourceBlock.id) <= 0}
                                title={t('moveUpInOriginal')}
                              >
                                <ArrowUp aria-hidden="true" />
                              </button><button
                                type="button"
                                onclick={() => moveSource(sourceBlock.id, 1)}
                                disabled={sourceIndex(sourceBlock.id) >=
                                  sourceBlocks.length - 1}
                                title={t('moveDownInOriginal')}
                              >
                                <ArrowDown aria-hidden="true" />
                              </button>
                            </div>{/if}
                        </div>
                        {#if editBoth}
                          {#if sourceManaged}
                            <div class="translation-managed-widget">
                              <Users aria-hidden="true" />
                              <div>
                                <strong>
                                  {managedLabel(
                                    managedDefinition(sourceManaged)?.label
                                  )}
                                </strong>
                                <p>{t('managedOriginalLinked')}</p>
                              </div>
                              {#if managedDefinition(sourceManaged)?.adminPath}<a
                                  href={cmsPath(
                                    managedDefinition(sourceManaged)
                                      ?.adminPath as `/${string}`
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  {t('editManagedContent')}
                                  <ExternalLink aria-hidden="true" />
                                </a>{/if}
                            </div>
                          {:else}
                            <RichTextEditor
                              value={sourceBlock.html}
                              locale={source.locale}
                              variant="translation"
                              submitValue={false}
                              {dynamicBlock}
                              {dataBlocks}
                              allowedBlocks={editorProfile.allowedBlocks}
                              openBlockDialogOnMount={pendingBlockDialog?.side ===
                                'source' &&
                                pendingBlockDialog.id === sourceBlock.id}
                              onblockdialogclose={finishPendingBlockDialog}
                              onchange={(html) =>
                                updateSourceBlock(sourceBlock.id, html)}
                            />
                          {/if}
                          <div class="translation-unit-actions">
                            <button
                              class="danger"
                              type="button"
                              onclick={() => removeSource(sourceBlock.id)}
                            >
                              <Trash2 aria-hidden="true" />{t(
                                'removeFromOriginal'
                              )}
                            </button>
                          </div>
                        {:else if sourceManaged}
                          <div class="translation-managed-widget">
                            <Users aria-hidden="true" />
                            <div>
                              <strong>
                                {managedLabel(
                                  managedDefinition(sourceManaged)?.label
                                )}
                              </strong>
                              <p>{t('managedOriginalReadOnly')}</p>
                            </div>
                            {#if managedDefinition(sourceManaged)?.adminPath}<a
                                href={cmsPath(
                                  managedDefinition(sourceManaged)
                                    ?.adminPath as `/${string}`
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                {t('editManagedContent')}
                                <ExternalLink aria-hidden="true" />
                              </a>{/if}
                          </div>
                        {:else}<div class="translation-readonly-content">
                            <!-- eslint-disable-next-line svelte/no-at-html-tags -- Persisted rich text and source snapshots follow the CMS sanitization contract. -->
                            {@html sourceBlock.html}
                          </div>{/if}
                        {#if state?.status === 'outdated' && state.sourceSnapshot}<details>
                            <summary>{t('previousOriginalUsed')}</summary>
                            <div class="rendered-content">
                              <!-- eslint-disable-next-line svelte/no-at-html-tags -- Persisted rich text and source snapshots follow the CMS sanitization contract. -->
                              {@html state.sourceSnapshot}
                            </div>
                          </details>{/if}
                      </div>
                      <div
                        class="translation-target-value"
                        data-translation-drop-side="target"
                        data-block-id={targetId ?? ''}
                        data-counterpart-id={sourceBlock.id}
                      >
                        {#if pairedTarget && targetId}
                          <div class="translation-target-order">
                            <strong>
                              {t('translationPosition', {
                                number: targetIndex(targetId) + 1,
                                total: targetBlocks.length
                              })}
                            </strong>
                            <div>
                              <button
                                type="button"
                                onclick={() => moveTarget(targetId, -1)}
                                disabled={targetIndex(targetId) <= 0}
                                title={t('moveUpInTranslation')}
                              >
                                <ArrowUp aria-hidden="true" />
                              </button><button
                                type="button"
                                onclick={() => moveTarget(targetId, 1)}
                                disabled={targetIndex(targetId) >=
                                  targetBlocks.length - 1}
                                title={t('moveDownInTranslation')}
                              >
                                <ArrowDown aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                          {#if targetManaged}
                            <div class="translation-managed-widget">
                              <Users aria-hidden="true" />
                              <div>
                                <strong>
                                  {managedLabel(
                                    managedDefinition(targetManaged)?.label
                                  )}
                                </strong>
                                <p>
                                  {managedDefinition(targetManaged)
                                    ?.translationGuidance ??
                                    t('managedTranslationFallback')}
                                </p>
                              </div>
                              {#if managedDefinition(targetManaged)?.adminPath}<a
                                  href={cmsPath(
                                    managedDefinition(targetManaged)
                                      ?.adminPath as `/${string}`
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  {t('editManagedContent')}
                                  <ExternalLink aria-hidden="true" />
                                </a>{/if}
                            </div>
                          {:else}
                            <RichTextEditor
                              value={pairedTarget.html}
                              locale={target.locale}
                              variant="translation"
                              submitValue={false}
                              {dynamicBlock}
                              {dataBlocks}
                              allowedBlocks={editorProfile.allowedBlocks}
                              openBlockDialogOnMount={pendingBlockDialog?.side ===
                                'target' && pendingBlockDialog.id === targetId}
                              onblockdialogclose={finishPendingBlockDialog}
                              onchange={(html) => updateBlock(targetId, html)}
                            />
                          {/if}
                          <div class="translation-unit-actions">
                            <button
                              type="button"
                              onclick={() => copyBlock(sourceBlock, targetId)}
                            >
                              <RotateCcw aria-hidden="true" />{t(
                                'copyFromOriginal'
                              )}
                            </button><button
                              class="danger"
                              type="button"
                              onclick={() => removeTarget(targetId)}
                            >
                              <Trash2 aria-hidden="true" />{t(
                                'removeFromTranslation'
                              )}
                            </button>
                          </div>
                        {:else}<div class="translation-missing-target">
                            <p>{t('missingTranslationText')}</p>
                            <button
                              class="button-primary"
                              type="button"
                              onclick={() => createTarget(sourceBlock)}
                            >
                              <Plus aria-hidden="true" />{t(
                                'createTranslation'
                              )}
                            </button>
                          </div>{/if}
                      </div>
                    </div>
                  </article>
                {/if}
              {/each}

              {#each targetBlocks.filter((block) => !blockState[block.id] || !sourceById.has(blockState[block.id]?.sourceBlockId)) as orphan (orphan.id)}
                {const orphanState = $derived(blockState[orphan.id])}
                {const orphanManaged = $derived(
                  managedKindFromBlockHtml(orphan.html)
                )}
                {#if !needsAttentionOnly || Boolean(orphanState)}
                  <article
                    class={`translation-unit ${orphanState ? 'translation-unit-outdated' : 'translation-unit-target-only'}`}
                  >
                    <header>
                      <strong>
                        {orphanState
                          ? t('originalRemoved')
                          : t('translationOnlyBlock', {
                              label: blockDisplayLabel(orphan)
                            })}
                      </strong>
                      <div class="translation-unit-header-actions">
                        <span class="translation-unit-status">
                          {orphanState
                            ? statusLabel('outdated')
                            : t('translationOnlyStatus')}
                        </span>
                        {#if orphanState}<button
                            class="translation-review-action"
                            type="button"
                            onclick={() => keepTargetOnly(orphan.id)}
                            aria-label={t('keepBlockOnlyInTranslation')}
                            title={t('keepOnlyInTranslation')}
                          >
                            <Check aria-hidden="true" />
                          </button>{/if}
                      </div>
                    </header>
                    <div class="translation-unit-columns">
                      <div
                        class="translation-source-value rendered-content"
                        data-translation-drop-side="source"
                        data-counterpart-id={orphan.id}
                      >
                        {#if orphanState?.sourceSnapshot}<p class="field-help">
                            {t('previousOriginalText')}
                          </p>
                          <!-- eslint-disable-next-line svelte/no-at-html-tags -- Persisted rich text and source snapshots follow the CMS sanitization contract. -->
                          {@html orphanState.sourceSnapshot}{:else}<p>
                            {t('noBlockInOriginal')}
                          </p>{/if}
                      </div>
                      <div
                        class="translation-target-value"
                        data-translation-drop-side="target"
                        data-block-id={orphan.id}
                      >
                        <div class="translation-target-order">
                          <strong>
                            {t('translationPosition', {
                              number: targetIndex(orphan.id) + 1,
                              total: targetBlocks.length
                            })}
                          </strong>
                          <div>
                            <button
                              type="button"
                              onclick={() => moveTarget(orphan.id, -1)}
                              disabled={targetIndex(orphan.id) <= 0}
                            >
                              <ArrowUp aria-hidden="true" />
                            </button><button
                              type="button"
                              onclick={() => moveTarget(orphan.id, 1)}
                              disabled={targetIndex(orphan.id) >=
                                targetBlocks.length - 1}
                            >
                              <ArrowDown aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                        {#if orphanManaged}
                          <div class="translation-managed-widget">
                            <Users aria-hidden="true" />
                            <div>
                              <strong>
                                {managedLabel(
                                  managedDefinition(orphanManaged)?.label
                                )}
                              </strong>
                              <p>{t('managedTranslationOnly')}</p>
                            </div>
                            {#if managedDefinition(orphanManaged)?.adminPath}<a
                                href={cmsPath(
                                  managedDefinition(orphanManaged)
                                    ?.adminPath as `/${string}`
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                {t('editManagedContent')}
                                <ExternalLink aria-hidden="true" />
                              </a>{/if}
                          </div>
                        {:else}
                          <RichTextEditor
                            value={orphan.html}
                            locale={target.locale}
                            variant="translation"
                            submitValue={false}
                            {dynamicBlock}
                            {dataBlocks}
                            allowedBlocks={editorProfile.allowedBlocks}
                            openBlockDialogOnMount={pendingBlockDialog?.side ===
                              'target' && pendingBlockDialog.id === orphan.id}
                            onblockdialogclose={finishPendingBlockDialog}
                            onchange={(html) => updateBlock(orphan.id, html)}
                          />
                        {/if}
                        <div class="translation-unit-actions">
                          <button
                            class="danger"
                            type="button"
                            onclick={() => removeTarget(orphan.id)}
                          >
                            <Trash2 aria-hidden="true" />{t(
                              'removeFromTranslation'
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                {/if}
              {/each}
            </div>
          </div>
        {/if}
      </details>
    {/if}
  </div>
</section>

{#if bodyEnabled}
  <textarea
    class="visually-hidden"
    aria-hidden="true"
    tabindex="-1"
    name="bodyHtml"
    value={assembleTranslationBlocks(targetBlocks)}></textarea>
{/if}
<textarea
  class="visually-hidden"
  aria-hidden="true"
  tabindex="-1"
  name="translationBlockState"
  value={JSON.stringify(blockState)}></textarea>
<textarea
  class="visually-hidden"
  aria-hidden="true"
  tabindex="-1"
  name="translationFieldState"
  value={JSON.stringify(fieldState)}></textarea>
