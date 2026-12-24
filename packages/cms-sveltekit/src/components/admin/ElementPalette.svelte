<script lang="ts">
  import {
    Code2,
    GripVertical,
    Heading2,
    Heading3,
    Highlighter,
    ImagePlus,
    GalleryHorizontal,
    List,
    ListOrdered,
    FileUp,
    MapPin,
    MessageSquareQuote,
    Pilcrow,
    Plus,
    Quote,
    Table2,
    LayoutTemplate,
    Users,
    Workflow,
    X
  } from '@lucide/svelte';
  import {
    type PaletteBlockKind,
    type PaletteElement,
    type PaletteScope
  } from '@carlinacms/sveltekit/editor/block-catalog';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { blockPaletteText } from './block-palette.text';

  const t = useInterfaceText(blockPaletteText);
  const format = useInterfaceFormat();

  const {
    open,
    elements,
    scope = 'single',
    scopes = ['single'],
    disabledKinds = [],
    title,
    onclose,
    onpick,
    onimportdocx,
    onscopechange,
    ondragstart,
    ondragmove,
    ondrop,
    ondragend
  }: {
    open: boolean;
    elements: PaletteElement[];
    scope?: PaletteScope;
    scopes?: PaletteScope[];
    disabledKinds?: PaletteBlockKind[];
    title?: string;
    onclose: () => void;
    onpick: (kind: PaletteBlockKind) => void;
    onimportdocx?: () => void;
    onscopechange?: (scope: PaletteScope) => void;
    ondragstart?: (kind: PaletteBlockKind) => void;
    ondragmove?: (kind: PaletteBlockKind, x: number, y: number) => void;
    ondrop?: (kind: PaletteBlockKind, x: number, y: number) => void;
    ondragend?: () => void;
  } = $props();

  let pointerDrag = $state<{
    kind: PaletteBlockKind;
    pointerId: number;
    startX: number;
    startY: number;
    dragging: boolean;
  } | null>(null);
  let suppressClickKind: PaletteBlockKind | null = null;
  const categories = $derived([
    ...new Set(elements.map((element) => element.category))
  ]);
  const heading = $derived(title ?? t('title'));
  const disabled = (kind: PaletteBlockKind) => disabledKinds.includes(kind);
  const scopeLabel = (value: PaletteScope) =>
    value === 'both'
      ? t('scopeBoth')
      : value === 'source'
        ? t('scopeSource')
        : value === 'target'
          ? t('scopeTarget')
          : t('scopePage');
  const categoryLabel = (category: PaletteElement['category']) =>
    category === 'Text'
      ? t('categoryText')
      : category === 'Feature'
        ? t('categoryFeature')
        : category === 'Media'
          ? t('categoryMedia')
          : t('categoryManaged');
  const elementLabel = (element: PaletteElement) => {
    switch (element.kind) {
      case 'paragraph':
        return t('paragraphLabel');
      case 'heading2':
        return t('heading2Label');
      case 'heading3':
        return t('heading3Label');
      case 'bulletList':
        return t('bulletListLabel');
      case 'orderedList':
        return t('orderedListLabel');
      case 'blockquote':
        return t('blockquoteLabel');
      case 'code':
        return t('codeLabel');
      case 'mermaid':
        return t('mermaidLabel');
      case 'table':
        return t('tableLabel');
      case 'address':
        return t('addressLabel');
      case 'highlight':
        return t('highlightLabel');
      case 'quoteCard':
        return t('quoteCardLabel');
      case 'figure':
        return t('figureLabel');
      case 'gallery':
        return t('galleryLabel');
      default:
        return element.labels?.[format.language] || element.label;
    }
  };
  const elementDescription = (element: PaletteElement) => {
    switch (element.kind) {
      case 'paragraph':
        return t('paragraphDescription');
      case 'heading2':
        return t('heading2Description');
      case 'heading3':
        return t('heading3Description');
      case 'bulletList':
        return t('bulletListDescription');
      case 'orderedList':
        return t('orderedListDescription');
      case 'blockquote':
        return t('blockquoteDescription');
      case 'code':
        return t('codeDescription');
      case 'mermaid':
        return t('mermaidDescription');
      case 'table':
        return t('tableDescription');
      case 'address':
        return t('addressDescription');
      case 'highlight':
        return t('highlightDescription');
      case 'quoteCard':
        return t('quoteCardDescription');
      case 'figure':
        return t('figureDescription');
      case 'gallery':
        return t('galleryDescription');
      default:
        return element.description;
    }
  };
  const startPointer = (event: PointerEvent, kind: PaletteBlockKind) => {
    if (disabled(kind) || event.button !== 0) return;
    pointerDrag = {
      kind,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      dragging: false
    };
  };
  const movePointer = (event: PointerEvent) => {
    if (!pointerDrag || pointerDrag.pointerId !== event.pointerId) return;
    if (
      !pointerDrag.dragging &&
      Math.hypot(
        event.clientX - pointerDrag.startX,
        event.clientY - pointerDrag.startY
      ) >= 6
    ) {
      pointerDrag.dragging = true;
      ondragstart?.(pointerDrag.kind);
    }
    if (pointerDrag.dragging) {
      event.preventDefault();
      ondragmove?.(pointerDrag.kind, event.clientX, event.clientY);
    }
  };
  const finishPointer = (event: PointerEvent, cancelled = false) => {
    if (!pointerDrag || pointerDrag.pointerId !== event.pointerId) return;
    const finished = pointerDrag;
    pointerDrag = null;
    if (!finished.dragging) return;
    suppressClickKind = finished.kind;
    if (!cancelled) ondrop?.(finished.kind, event.clientX, event.clientY);
    ondragend?.();
    setTimeout(() => {
      if (suppressClickKind === finished.kind) suppressClickKind = null;
    }, 0);
  };
  const pick = (kind: PaletteBlockKind) => {
    if (suppressClickKind === kind) {
      suppressClickKind = null;
      return;
    }
    onpick(kind);
  };

  // The button that opened the palette keeps the focus when Escape closes
  // it, as the field panel returns focus to its own opener.
  let opener: HTMLElement | null = null;
  $effect(() => {
    if (
      open &&
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body &&
      !document.activeElement.closest('.element-palette')
    )
      opener = document.activeElement;
  });
  const closeOnEscape = (event: KeyboardEvent) => {
    // A dialog opened over the palette closes on its own Escape, not it.
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (event.target instanceof Element && event.target.closest('dialog'))
      return;
    onclose();
    if (opener?.isConnected) opener.focus();
  };
</script>

<svelte:window
  onpointermove={movePointer}
  onpointerup={(event) => finishPointer(event)}
  onpointercancel={(event) => finishPointer(event, true)}
  onkeydown={open ? closeOnEscape : undefined}
/>

{#if open}
  <aside
    class="element-palette"
    data-cms-ui
    lang={format.language}
    aria-label={heading}
  >
    <header>
      <h2>{heading}</h2>
      <button type="button" onclick={onclose}>
        <X aria-hidden="true" /><span class="visually-hidden">
          {t('closePalette')}
        </span>
      </button>
    </header>
    {#if scopes.length > 1}
      <div
        class="element-palette-scopes"
        role="group"
        aria-label={t('placeBlockOn')}
      >
        {#each scopes as option (option)}
          <button
            type="button"
            class={{ active: scope === option }}
            aria-pressed={scope === option}
            onclick={() => onscopechange?.(option)}
          >
            {scopeLabel(option)}
          </button>
        {/each}
      </div>
    {/if}
    <p class="element-palette-help">
      <GripVertical aria-hidden="true" />
      {t('help')}
    </p>
    <div class="element-palette-scroll">
      {#if onimportdocx}
        <section
          class="element-palette-category"
          aria-labelledby="palette-import"
        >
          <h3 id="palette-import">{t('importCategory')}</h3>
          <div class="element-palette-grid">
            <button
              type="button"
              title={t('importWordTitle')}
              onclick={onimportdocx}
            >
              <span
                class="element-palette-drag element-palette-drag-placeholder"
                aria-hidden="true"
              ></span>
              <FileUp aria-hidden="true" />
              <span>
                <strong>{t('wordDocument')}</strong><small>
                  {t('wordDocumentDescription')}
                </small>
              </span>
              <Plus class="element-palette-add" aria-hidden="true" />
            </button>
          </div>
        </section>
      {/if}
      {#each categories as category (category)}
        <section
          class="element-palette-category"
          aria-labelledby={`palette-${category.toLowerCase()}`}
        >
          <h3 id={`palette-${category.toLowerCase()}`}>
            {categoryLabel(category)}
          </h3>
          <div class="element-palette-grid">
            {#each elements.filter((element) => element.category === category) as element (element.kind)}
              <button
                type="button"
                disabled={disabled(element.kind)}
                class={{
                  'is-pointer-dragging':
                    pointerDrag?.kind === element.kind && pointerDrag.dragging
                }}
                title={disabled(element.kind)
                  ? t('alreadyPresent', { label: elementLabel(element) })
                  : t('addBlockForLabel', { label: elementLabel(element) })}
                onpointerdown={(event) => startPointer(event, element.kind)}
                onclick={() => pick(element.kind)}
              >
                <span class="element-palette-drag">
                  <GripVertical aria-hidden="true" />
                </span>
                {#if element.kind === 'paragraph'}<Pilcrow aria-hidden="true" />
                {:else if element.kind === 'heading2'}<Heading2
                    aria-hidden="true"
                  />
                {:else if element.kind === 'heading3'}<Heading3
                    aria-hidden="true"
                  />
                {:else if element.kind === 'bulletList'}<List
                    aria-hidden="true"
                  />
                {:else if element.kind === 'orderedList'}<ListOrdered
                    aria-hidden="true"
                  />
                {:else if element.kind === 'blockquote'}<Quote
                    aria-hidden="true"
                  />
                {:else if element.kind === 'code'}<Code2 aria-hidden="true" />
                {:else if element.kind === 'mermaid'}<Workflow
                    aria-hidden="true"
                  />
                {:else if element.kind === 'table'}<Table2 aria-hidden="true" />
                {:else if element.kind === 'address'}<MapPin
                    aria-hidden="true"
                  />
                {:else if element.kind === 'highlight'}<Highlighter
                    aria-hidden="true"
                  />
                {:else if element.kind === 'quoteCard'}<MessageSquareQuote
                    aria-hidden="true"
                  />
                {:else if element.kind === 'figure'}<ImagePlus
                    aria-hidden="true"
                  />
                {:else if element.kind === 'gallery'}<GalleryHorizontal
                    aria-hidden="true"
                  />
                {:else if element.kind.startsWith('data:')}<LayoutTemplate
                    aria-hidden="true"
                  />
                {:else}<Users aria-hidden="true" />{/if}
                <span>
                  <strong>{elementLabel(element)}</strong><small>
                    {disabled(element.kind)
                      ? t('alreadyOnPage')
                      : elementDescription(element)}
                  </small>
                </span>
                <Plus class="element-palette-add" aria-hidden="true" />
              </button>
            {/each}
          </div>
        </section>
      {/each}
    </div>
  </aside>
{/if}
