<script lang="ts">
  import { tick } from 'svelte';
  import { on } from 'svelte/events';
  import {
    clampLightboxZoom,
    fitLightboxImage,
    lightboxZoomScroll
  } from '../internal/media-lightbox-geometry';
  import {
    ChevronLeft,
    ChevronRight,
    Minus,
    Plus,
    RotateCcw,
    X
  } from '@lucide/svelte';

  export type MediaLightboxItem = {
    src: string;
    kind: 'image' | 'video' | 'diagram';
    alt: string;
    caption: string;
    description?: string;
    svg?: string;
    poster?: string;
    captionsSrc?: string;
    captionsLocale?: string;
    captionsLabel?: string;
  };

  export type MediaLightboxLabels = {
    viewer: string;
    close: string;
    previous: string;
    next: string;
    zoomIn: string;
    zoomOut: string;
    resetZoom: string;
    zoomControls: string;
    itemPosition: (current: number, total: number) => string;
  };

  const defaultLabels: MediaLightboxLabels = {
    viewer: 'Media viewer',
    close: 'Close media viewer',
    previous: 'Previous media item',
    next: 'Next media item',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    resetZoom: 'Reset zoom',
    zoomControls: 'Media zoom controls',
    itemPosition: (current, total) => `${current} of ${total}`
  };

  /* eslint-disable prefer-const -- Read-only and writable bindable props share one reactive declaration. */
  let {
    items,
    activeIndex = $bindable(-1),
    labels = defaultLabels,
    onrequestclose
  }: {
    items: MediaLightboxItem[];
    activeIndex?: number;
    labels?: Partial<MediaLightboxLabels>;
    onrequestclose?: () => void;
  } = $props();
  /* eslint-enable prefer-const */

  let dialog = $state<HTMLDialogElement>();
  let closeButton = $state<HTMLButtonElement>();
  let stage = $state<HTMLDivElement>();
  let stageWidth = $state(0);
  let stageHeight = $state(0);
  let imageNaturalWidth = $state(0);
  let imageNaturalHeight = $state(0);
  const imageFit = $derived(
    fitLightboxImage({
      naturalWidth: imageNaturalWidth,
      naturalHeight: imageNaturalHeight,
      viewportWidth: stageWidth,
      viewportHeight: stageHeight
    })
  );
  let zoom = $state(1);
  let pan = $state<{
    pointerId: number;
    x: number;
    y: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  let zoomEpoch = 0;
  let zoomQueue = Promise.resolve();
  let previousIndex = -1;
  const resolvedLabels = $derived({ ...defaultLabels, ...labels });
  const current = $derived(items[activeIndex]);

  const close = () => {
    if (dialog?.open) dialog.close();
    else {
      activeIndex = -1;
      onrequestclose?.();
    }
  };
  const closed = () => {
    finishPan();
    zoomEpoch += 1;
    activeIndex = -1;
    zoom = 1;
    onrequestclose?.();
  };
  const move = (amount: number) => {
    if (!items.length) return;
    finishPan();
    activeIndex = (activeIndex + amount + items.length) % items.length;
  };
  const requestZoom = (
    change: { amount: number } | { factor: number },
    origin?: { x: number; y: number }
  ) => {
    if (current?.kind === 'image' && !imageFit) return;
    const viewport = stage;
    const epoch = zoomEpoch;
    finishPan();
    // Serialize DOM measurements so rapid trackpad events use the last rendered
    // scale and scroll position, rather than mixing old and new coordinates.
    zoomQueue = zoomQueue.then(async () => {
      if (
        !viewport ||
        stage !== viewport ||
        epoch !== zoomEpoch ||
        !dialog?.open
      )
        return;
      const media = viewport.firstElementChild;
      if (!(media instanceof HTMLElement)) return;
      const previousZoom = zoom;
      const nextZoom = clampLightboxZoom(
        'factor' in change
          ? previousZoom * change.factor
          : Math.round((previousZoom + change.amount) * 4) / 4
      );
      if (nextZoom === previousZoom) return;
      const bounds = viewport.getBoundingClientRect();
      const mediaBounds = media.getBoundingClientRect();
      const point = origin
        ? { x: origin.x - bounds.left, y: origin.y - bounds.top }
        : { x: viewport.clientWidth / 2, y: viewport.clientHeight / 2 };
      const scroll = { x: viewport.scrollLeft, y: viewport.scrollTop };
      const previousOffset = {
        x: mediaBounds.left - bounds.left + scroll.x,
        y: mediaBounds.top - bounds.top + scroll.y
      };
      zoom = nextZoom;
      await tick();
      if (stage !== viewport || epoch !== zoomEpoch || !dialog?.open) return;
      const nextBounds = media.getBoundingClientRect();
      const nextScroll = lightboxZoomScroll({
        point,
        scroll,
        previousOffset,
        nextOffset: {
          x: nextBounds.left - bounds.left + viewport.scrollLeft,
          y: nextBounds.top - bounds.top + viewport.scrollTop
        },
        previousZoom,
        nextZoom
      });
      viewport.scrollLeft = nextScroll.x;
      viewport.scrollTop = nextScroll.y;
    });
  };
  const adjustZoom = (amount: number) => requestZoom({ amount });
  const resetZoom = () => {
    finishPan();
    zoomEpoch += 1;
    zoom = 1;
    stage?.scrollTo(0, 0);
  };
  const wheel = (event: WheelEvent) => {
    if (
      current?.kind === 'video' ||
      (current?.kind === 'image' && !imageFit) ||
      event.shiftKey ||
      Math.abs(event.deltaX) > Math.abs(event.deltaY) ||
      !event.deltaY ||
      !Number.isFinite(event.deltaY)
    )
      return;
    event.preventDefault();
    const unit =
      event.deltaMode === 1
        ? 16
        : event.deltaMode === 2
          ? (stage?.clientHeight ?? 1)
          : 1;
    const delta = Math.max(-240, Math.min(240, event.deltaY * unit));
    requestZoom(
      { factor: Math.exp(-delta * 0.002) },
      { x: event.clientX, y: event.clientY }
    );
  };
  const startPan = (event: PointerEvent) => {
    if (
      !stage ||
      current?.kind === 'video' ||
      event.pointerType === 'touch' ||
      event.button !== 0 ||
      (stage.scrollWidth <= stage.clientWidth &&
        stage.scrollHeight <= stage.clientHeight)
    )
      return;
    event.preventDefault();
    stage.focus({ preventScroll: true });
    stage.setPointerCapture(event.pointerId);
    pan = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      scrollLeft: stage.scrollLeft,
      scrollTop: stage.scrollTop
    };
  };
  const panMove = (event: PointerEvent) => {
    if (!stage || !pan || event.pointerId !== pan.pointerId) return;
    stage.scrollLeft = pan.scrollLeft - (event.clientX - pan.x);
    stage.scrollTop = pan.scrollTop - (event.clientY - pan.y);
  };
  function finishPan(event?: PointerEvent) {
    if (!pan || (event && event.pointerId !== pan.pointerId)) return;
    if (stage?.hasPointerCapture(pan.pointerId))
      stage.releasePointerCapture(pan.pointerId);
    pan = null;
  }
  const keydown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (current?.kind === 'video' && event.target instanceof HTMLVideoElement) {
      return;
    }
    if (
      event.target === stage &&
      stage &&
      (stage.scrollWidth > stage.clientWidth ||
        stage.scrollHeight > stage.clientHeight)
    ) {
      const directions: Record<string, [number, number]> = {
        ArrowLeft: [-64, 0],
        ArrowRight: [64, 0],
        ArrowUp: [0, -64],
        ArrowDown: [0, 64]
      };
      const delta = directions[event.key];
      if (delta) {
        event.preventDefault();
        stage.scrollBy(delta[0], delta[1]);
        return;
      }
    }
    if (event.key === 'ArrowLeft' && items.length > 1) {
      event.preventDefault();
      move(-1);
    }
    if (event.key === 'ArrowRight' && items.length > 1) {
      event.preventDefault();
      move(1);
    }
    if ((event.key === '+' || event.key === '=') && current?.kind !== 'video') {
      event.preventDefault();
      adjustZoom(0.25);
    }
    if (event.key === '-' && current?.kind !== 'video') {
      event.preventDefault();
      adjustZoom(-0.25);
    }
    if (event.key === '0' && current?.kind !== 'video') {
      event.preventDefault();
      resetZoom();
    }
  };

  $effect(() => {
    if (activeIndex !== previousIndex) {
      previousIndex = activeIndex;
      imageNaturalWidth = 0;
      imageNaturalHeight = 0;
      zoomEpoch += 1;
      zoom = 1;
      stage?.scrollTo(0, 0);
    }
    if (!dialog) return;
    if (activeIndex >= 0 && current && !dialog.open) {
      dialog.showModal();
      void tick().then(() => closeButton?.focus());
    } else if ((activeIndex < 0 || !current) && dialog.open) {
      dialog.close();
    }
  });

  $effect(() => {
    if (!stage) return;
    return on(stage, 'wheel', wheel, { passive: false });
  });
</script>

<dialog
  bind:this={dialog}
  class="content-lightbox"
  aria-label={resolvedLabels.viewer}
  onclose={closed}
  onkeydown={keydown}
  onclick={(event) => {
    if (event.target === event.currentTarget) close();
  }}
>
  {#if current}
    <button
      class="lightbox-close"
      bind:this={closeButton}
      type="button"
      onclick={close}
    >
      <X aria-hidden="true" />
      <span class="visually-hidden">{resolvedLabels.close}</span>
    </button>

    {#if items.length > 1}
      <button class="lightbox-previous" type="button" onclick={() => move(-1)}>
        <ChevronLeft aria-hidden="true" />
        <span class="visually-hidden">{resolvedLabels.previous}</span>
      </button>
    {/if}

    <figure
      class={{
        'lightbox-video': current.kind === 'video',
        'lightbox-diagram': current.kind === 'diagram'
      }}
    >
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (The scrollable media region receives focus for keyboard panning.) -->
      <div
        class="lightbox-media-stage"
        bind:this={stage}
        bind:clientWidth={stageWidth}
        bind:clientHeight={stageHeight}
        tabindex={current.kind === 'video' ? undefined : 0}
        role={current.kind === 'video' ? undefined : 'region'}
        aria-label={current.kind === 'video'
          ? undefined
          : current.alt || current.caption || resolvedLabels.viewer}
        aria-keyshortcuts={current.kind === 'video'
          ? undefined
          : 'ArrowLeft ArrowRight ArrowUp ArrowDown'}
        style:cursor={current.kind !== 'video' && zoom > 1
          ? pan
            ? 'grabbing'
            : 'grab'
          : undefined}
        style:touch-action={current.kind === 'video'
          ? undefined
          : 'pan-x pan-y pinch-zoom'}
        onpointerdown={startPan}
        onpointermove={panMove}
        onpointerup={finishPan}
        onpointercancel={finishPan}
        onlostpointercapture={finishPan}
      >
        {#if current.kind === 'video'}
          {#key current.src}
            <!-- svelte-ignore a11y_media_has_caption (published videos require a localized WebVTT track; legacy drafts remain previewable) -->
            <video
              src={current.src}
              poster={current.poster}
              aria-label={current.alt || current.caption || 'Video'}
              controls
              playsinline
              preload="metadata"
            >
              {#if current.captionsSrc}
                <track
                  kind="captions"
                  src={current.captionsSrc}
                  srclang={current.captionsLocale || 'en'}
                  label={current.captionsLabel || 'Captions'}
                  default
                />
              {/if}
            </video>
          {/key}
        {:else if current.kind === 'diagram'}
          <div
            class="lightbox-diagram-svg"
            style:width={`${zoom * 100}%`}
            style:transition="none"
          >
            <!-- eslint-disable-next-line svelte/no-at-html-tags -- Diagram SVG must come from the strict engine renderer or an equivalently sanitized provider. -->
            {@html current.svg ?? ''}
          </div>
        {:else}
          {#key `${activeIndex}:${current.src}`}
            <img
              src={current.src}
              alt={current.alt}
              draggable="false"
              style:transition="none"
              style:flex-shrink="0"
              style:max-width={imageFit ? 'none' : undefined}
              style:max-height={imageFit ? 'none' : undefined}
              style:width={imageFit ? `${imageFit.width * zoom}px` : undefined}
              style:height={imageFit
                ? `${imageFit.height * zoom}px`
                : undefined}
              onload={(event) => {
                const image = event.currentTarget;
                if (!(image instanceof HTMLImageElement)) return;
                imageNaturalWidth = image.naturalWidth;
                imageNaturalHeight = image.naturalHeight;
              }}
            />
          {/key}
        {/if}
      </div>
      {#if current.caption}<figcaption>{current.caption}</figcaption>{/if}
      <span class="lightbox-position" aria-live="polite">
        {resolvedLabels.itemPosition(activeIndex + 1, items.length)}
      </span>
    </figure>

    {#if current.kind !== 'video'}
      <div
        class="lightbox-zoom-controls"
        aria-label={resolvedLabels.zoomControls}
      >
        <button
          type="button"
          onclick={() => adjustZoom(-0.25)}
          disabled={zoom <= 1}
        >
          <Minus aria-hidden="true" />
          <span class="visually-hidden">{resolvedLabels.zoomOut}</span>
        </button>
        <output aria-live="polite">{Math.round(zoom * 100)}%</output>
        <button
          type="button"
          onclick={() => adjustZoom(0.25)}
          disabled={zoom >= 4 || (current.kind === 'image' && !imageFit)}
        >
          <Plus aria-hidden="true" />
          <span class="visually-hidden">{resolvedLabels.zoomIn}</span>
        </button>
        <button type="button" onclick={resetZoom} disabled={zoom === 1}>
          <RotateCcw aria-hidden="true" />
          <span class="visually-hidden">{resolvedLabels.resetZoom}</span>
        </button>
      </div>
    {/if}

    {#if items.length > 1}
      <button class="lightbox-next" type="button" onclick={() => move(1)}>
        <ChevronRight aria-hidden="true" />
        <span class="visually-hidden">{resolvedLabels.next}</span>
      </button>
    {/if}
  {/if}
</dialog>
