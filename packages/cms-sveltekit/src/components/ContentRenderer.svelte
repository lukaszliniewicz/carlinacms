<script lang="ts">
  import { SvelteMap } from 'svelte/reactivity';
  import MediaLightbox, {
    type MediaLightboxItem,
    type MediaLightboxLabels
  } from './MediaLightbox.svelte';
  import {
    renderMermaidSvg,
    type MermaidDiagramInput
  } from '@carlinacms/sveltekit/diagrams/mermaid';
  import { THEME_PREFERENCE_EVENT } from '@carlinacms/sveltekit/theme-preference';
  import { splitDataBlocks } from '@carlinacms/core/data-blocks';
  import {
    dataBlockComponent,
    dataBlockRendering
  } from '@carlinacms/sveltekit/content/data-block-rendering';
  import { contentRendererLabelsFromContext } from '@carlinacms/sveltekit/content/content-renderer-labels';

  export type DiagramLabels = {
    expand: string;
    loading: string;
    error: string;
  };

  const defaultDiagramLabels: DiagramLabels = {
    expand: 'Enlarge diagram',
    loading: 'Rendering diagram…',
    error: 'The diagram could not be rendered. Its source is shown instead.'
  };

  const {
    html,
    lightboxLabels,
    codeLabels,
    diagramLabels
  }: {
    html: string;
    lightboxLabels?: Partial<MediaLightboxLabels>;
    codeLabels?: { copy: string; copied: string };
    diagramLabels?: Partial<DiagramLabels>;
  } = $props();
  let content: HTMLDivElement;
  // Data blocks render with the site's components; without a rendering
  // context, or with no data block in the HTML, the body stays one string.
  const rendering = dataBlockRendering();
  const segments = $derived(
    rendering && html.includes('data-block-data')
      ? splitDataBlocks(html)
      : [{ type: 'html' as const, html }]
  );
  const blockMedia = $derived(rendering?.media?.() ?? {});
  const blockReferences = $derived(rendering?.references?.() ?? {});
  let items = $state<MediaLightboxItem[]>([]);
  let activeIndex = $state(-1);
  let trigger = $state<HTMLElement | null>(null);
  let lightboxSequence = 0;
  // Labels passed in win, field by field; otherwise the page's language from
  // the locale layout's context; otherwise English.
  const contextLabels = contentRendererLabelsFromContext();
  const pageLabels = $derived(contextLabels?.());
  const resolvedLightboxLabels = $derived({
    ...pageLabels?.lightboxLabels,
    ...lightboxLabels
  });
  const resolvedCodeLabels = $derived(
    codeLabels ??
      pageLabels?.codeLabels ?? { copy: 'Copy code', copied: 'Copied' }
  );
  const resolvedDiagramLabels = $derived({
    ...defaultDiagramLabels,
    ...pageLabels?.diagramLabels,
    ...diagramLabels
  });

  const itemFromAnchor = (anchor: HTMLAnchorElement): MediaLightboxItem => {
    const image = anchor.querySelector('img');
    const video = anchor.querySelector('video');
    const captions = video?.querySelector<HTMLTrackElement>(
      'track[kind="captions"]'
    );
    const figure = anchor.closest('figure');
    const explicitKind = anchor.dataset.lightboxKind;
    const kind =
      explicitKind === 'video' ||
      Boolean(video) ||
      /\.(?:mp4|webm)(?:$|[?#])/i.test(anchor.href)
        ? 'video'
        : 'image';
    return {
      src: anchor.href,
      kind,
      alt:
        image?.alt ??
        video?.getAttribute('aria-label') ??
        anchor.getAttribute('aria-label') ??
        '',
      caption:
        anchor.dataset.lightboxCaption ??
        figure?.querySelector('figcaption')?.textContent?.trim() ??
        '',
      poster: video?.poster || undefined,
      captionsSrc:
        anchor.dataset.lightboxCaptionsSrc ??
        captions?.getAttribute('src') ??
        undefined,
      captionsLocale:
        anchor.dataset.lightboxCaptionsLang ?? captions?.srclang ?? undefined,
      captionsLabel:
        anchor.dataset.lightboxCaptionsLabel ?? captions?.label ?? undefined
    };
  };
  const open = (anchor: HTMLAnchorElement) => {
    const gallery = anchor.closest('.content-gallery');
    const group = anchor.dataset.lightboxGroup;
    const anchors = gallery
      ? [
          ...gallery.querySelectorAll<HTMLAnchorElement>(
            'a[data-lightbox-item]'
          )
        ]
      : group
        ? [
            ...content.querySelectorAll<HTMLAnchorElement>(
              `a[data-lightbox-item][data-lightbox-group="${CSS.escape(group)}"]`
            )
          ]
        : [anchor];
    items = anchors.map(itemFromAnchor);
    activeIndex = Math.max(0, anchors.indexOf(anchor));
    trigger = anchor;
  };
  const openDiagram = (button: HTMLButtonElement) => {
    const figure = button.closest<HTMLElement>('figure.content-diagram');
    const svg = figure?.querySelector<SVGElement>(
      '.content-diagram-rendered svg'
    );
    if (!figure || !svg) return;
    const blockId = figure.dataset.blockId || `diagram-${Date.now()}`;
    const clone = svg.cloneNode(true) as SVGElement;
    const suffix = `-lightbox-${++lightboxSequence}`;
    const ids = new SvelteMap<string, string>();
    for (const element of [
      clone,
      ...clone.querySelectorAll<SVGElement>('[id]')
    ]) {
      const id = element.id;
      if (!id) continue;
      const next = `${id}${suffix}`;
      ids.set(id, next);
      element.id = next;
    }
    for (const element of [clone, ...clone.querySelectorAll('*')]) {
      for (const attribute of [...element.attributes]) {
        const value = /^(?:aria-labelledby|aria-describedby)$/i.test(
          attribute.name
        )
          ? attribute.value
              .split(/\s+/)
              .map((token) => ids.get(token) ?? token)
              .join(' ')
          : attribute.value
              .replace(/url\(#([^)]+)\)/g, (match, id: string) =>
                ids.has(id) ? `url(#${ids.get(id)})` : match
              )
              .replace(/^#(.+)$/, (match, id: string) =>
                ids.has(id) ? `#${ids.get(id)}` : match
              );
        if (value !== attribute.value) {
          element.setAttribute(attribute.name, value);
        }
      }
    }
    // Mermaid scopes its theme rules to the SVG root ID. The cloned SVG needs
    // the same namespace in embedded CSS as in its element/reference attributes.
    for (const style of clone.querySelectorAll('style')) {
      style.textContent = (style.textContent ?? '').replace(
        /#([A-Za-z_][\w-]*)/g,
        (match, id: string) => (ids.has(id) ? `#${ids.get(id)}` : match)
      );
    }
    items = [
      {
        src: `#${blockId}${suffix}`,
        kind: 'diagram',
        alt: figure.dataset.diagramTitle ?? '',
        description: figure.dataset.diagramDescription ?? '',
        caption: figure.querySelector('figcaption')?.textContent?.trim() ?? '',
        svg: clone.outerHTML
      }
    ];
    activeIndex = 0;
    trigger = button;
  };
  const onClick = (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    const diagramButton = target.closest<HTMLButtonElement>(
      'button[data-diagram-lightbox]'
    );
    if (diagramButton && content.contains(diagramButton)) {
      event.preventDefault();
      openDiagram(diagramButton);
      return;
    }
    const anchor = target.closest<HTMLAnchorElement>('a[data-lightbox-item]');
    if (!anchor || !content.contains(anchor)) return;
    event.preventDefault();
    open(anchor);
  };
  const restoreTrigger = () => {
    items = [];
    trigger?.focus();
    trigger = null;
  };
  $effect(() => {
    if (!content) return;
    void html;
    const currentDiagramLabels = resolvedDiagramLabels;
    content.addEventListener('click', onClick);
    let disposed = false;
    const renderTokens = new WeakMap<HTMLElement, symbol>();
    const figures = [
      ...content.querySelectorAll<HTMLElement>(
        'figure.content-diagram[data-content-block="mermaid"]'
      )
    ];
    const renderDiagram = async (figure: HTMLElement, force = false) => {
      if (
        !force &&
        ['loading', 'ready'].includes(figure.dataset.diagramState ?? '')
      )
        return;
      const sourceElement = figure.querySelector<HTMLElement>(
        'pre.content-diagram-source'
      );
      const code = sourceElement?.querySelector('code');
      if (!sourceElement || !code) return;
      figure.querySelector('.content-diagram-rendered')?.remove();
      figure.querySelector('[data-diagram-lightbox]')?.remove();
      sourceElement.hidden = false;
      const status = figure.querySelector<HTMLElement>(
        '.content-diagram-status'
      );
      const input: MermaidDiagramInput = {
        source: code.textContent ?? '',
        title: figure.dataset.diagramTitle ?? '',
        description: figure.dataset.diagramDescription ?? '',
        caption: figure.querySelector('figcaption')?.textContent?.trim() ?? '',
        blockId: figure.dataset.blockId
      };
      const token = Symbol('diagram-render');
      renderTokens.set(figure, token);
      figure.dataset.diagramState = 'loading';
      if (status) status.textContent = currentDiagramLabels.loading;
      try {
        const result = await renderMermaidSvg(input, figure);
        if (disposed || renderTokens.get(figure) !== token) return;
        const rendered = document.createElement('div');
        rendered.className = 'content-diagram-rendered';
        rendered.innerHTML = result.svg;
        const expand = document.createElement('button');
        expand.type = 'button';
        expand.className = 'content-diagram-expand';
        expand.dataset.diagramLightbox = 'true';
        expand.textContent = currentDiagramLabels.expand;
        expand.setAttribute('aria-label', currentDiagramLabels.expand);
        figure.insertBefore(rendered, sourceElement);
        figure.insertBefore(expand, sourceElement);
        sourceElement.hidden = true;
        figure.dataset.diagramState = 'ready';
        if (status) status.textContent = '';
      } catch {
        if (disposed || renderTokens.get(figure) !== token) return;
        figure.dataset.diagramState = 'error';
        sourceElement.hidden = false;
        if (status) status.textContent = currentDiagramLabels.error;
      }
    };
    for (const figure of figures) {
      const status = document.createElement('p');
      status.className = 'content-diagram-status';
      status.setAttribute('aria-live', 'polite');
      figure.insertBefore(status, figure.querySelector(':scope > figcaption'));
    }
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver(
            (entries) => {
              for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                observer?.unobserve(entry.target);
                void renderDiagram(entry.target as HTMLElement);
              }
            },
            { rootMargin: '320px 0px', threshold: 0.01 }
          );
    for (const figure of figures) {
      if (observer) observer.observe(figure);
      else void renderDiagram(figure);
    }
    const rerenderDiagrams = () => {
      for (const figure of figures) {
        if (figure.dataset.diagramState === 'ready') {
          void renderDiagram(figure, true);
        }
      }
    };
    window.addEventListener(THEME_PREFERENCE_EVENT, rerenderDiagrams);
    const copyButtons = [
      ...content.querySelectorAll<HTMLPreElement>('pre.content-code-block')
    ].flatMap((pre) => {
      const code = pre.querySelector('code');
      if (!code || pre.querySelector('.content-code-copy')) return [];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'content-code-copy';
      button.textContent = resolvedCodeLabels.copy;
      button.setAttribute('aria-label', resolvedCodeLabels.copy);
      const copyCode = async () => {
        try {
          await navigator.clipboard.writeText(code.textContent ?? '');
          button.textContent = resolvedCodeLabels.copied;
          button.setAttribute('aria-label', resolvedCodeLabels.copied);
          window.setTimeout(() => {
            button.textContent = resolvedCodeLabels.copy;
            button.setAttribute('aria-label', resolvedCodeLabels.copy);
          }, 1_500);
        } catch {
          button.textContent = resolvedCodeLabels.copy;
        }
      };
      const copy = () => {
        void copyCode();
      };
      button.addEventListener('click', copy);
      pre.append(button);
      return [{ button, copy }];
    });
    return () => {
      disposed = true;
      observer?.disconnect();
      window.removeEventListener(THEME_PREFERENCE_EVENT, rerenderDiagrams);
      content.removeEventListener('click', onClick);
      for (const figure of figures) {
        figure.querySelector('.content-diagram-rendered')?.remove();
        figure.querySelector('[data-diagram-lightbox]')?.remove();
        figure.querySelector('.content-diagram-status')?.remove();
        const source = figure.querySelector<HTMLElement>(
          'pre.content-diagram-source'
        );
        if (source) source.hidden = false;
        delete figure.dataset.diagramState;
      }
      for (const { button, copy } of copyButtons) {
        button.removeEventListener('click', copy);
        button.remove();
      }
    };
  });
</script>

<div class="rendered-content" bind:this={content}>
  {#each segments as segment, index (index)}
    {#if segment.type === 'html'}
      <!-- eslint-disable-next-line svelte/no-at-html-tags -- Caller supplies CMS-sanitized rich text; this component renders that contract. -->
      {@html segment.html}
    {:else if rendering}
      {const resolved = $derived(dataBlockComponent(rendering, segment.block))}
      {#if resolved}
        <resolved.component
          values={resolved.values}
          kind={segment.block.kind}
          blockId={segment.block.blockId}
          media={blockMedia}
          references={blockReferences}
        />
      {/if}
    {/if}
  {/each}
</div>
<MediaLightbox
  {items}
  bind:activeIndex
  labels={resolvedLightboxLabels}
  onrequestclose={restoreTrigger}
/>
