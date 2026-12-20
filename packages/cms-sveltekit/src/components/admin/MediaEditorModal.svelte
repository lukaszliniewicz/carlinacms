<script lang="ts">
  import {
    ArrowDown,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    ExternalLink,
    FileText,
    Move,
    Save
  } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import EditorDialog from './EditorDialog.svelte';
  import { pagePanelsText } from '../page-panels/page-panels.text';
  import { mediaPickerText } from './media-picker.text';

  const t = useInterfaceText(mediaPickerText);
  const common = useInterfaceText(commonText);
  const panels = useInterfaceText(pagePanelsText);
  const format = useInterfaceFormat();

  export type EditableMediaAsset = {
    id: string;
    filename: string;
    src: string;
    mimeType?: string;
    localizations: Record<string, string>;
    credit?: string | null;
    creditPending?: boolean;
    sourceUrl?: string | null;
    focalX: number;
    focalY: number;
    lockVersion: number;
  };

  const {
    asset,
    sourceLocale,
    targetLocale = sourceLocale,
    sourceName,
    targetName,
    onclose,
    onsaved
  }: {
    asset: EditableMediaAsset;
    sourceLocale: string;
    targetLocale?: string;
    sourceName?: string;
    targetName?: string;
    onclose: () => void;
    onsaved: (asset: EditableMediaAsset) => void;
  } = $props();

  const initialAsset = untrack(() => asset);
  const initialLocales = untrack(() => ({
    source: sourceLocale,
    target: targetLocale
  }));
  const sourceLabel = $derived(sourceName ?? format.languageName(sourceLocale));
  const targetLabel = $derived(targetName ?? format.languageName(targetLocale));
  const draft = $state<EditableMediaAsset>({
    ...initialAsset,
    localizations: { ...initialAsset.localizations }
  });
  let sourceAlt = $state(
    initialAsset.localizations[initialLocales.source] ?? ''
  );
  let targetAlt = $state(
    initialAsset.localizations[initialLocales.target] ?? ''
  );
  let repositioning = $state(false);
  let saving = $state(false);
  let message = $state('');
  let drag: {
    pointerId: number;
    x: number;
    y: number;
    focalX: number;
    focalY: number;
    width: number;
    height: number;
  } | null = null;
  let holdDelay: ReturnType<typeof setTimeout> | undefined;
  let holdInterval: ReturnType<typeof setInterval> | undefined;
  const isImage = $derived(
    !draft.mimeType || draft.mimeType.startsWith('image/')
  );
  const isVideo = $derived(Boolean(draft.mimeType?.startsWith('video/')));
  const isVisual = $derived(isImage || isVideo);
  const cropPreviews = $derived([
    { ratio: '16 / 9', label: t('cropWide') },
    { ratio: '4 / 3', label: t('cropLandscape') },
    { ratio: '1', label: t('cropSquare') }
  ]);
  const clamp = (value: number) =>
    Math.max(0, Math.min(100, Math.round(value)));

  const startDrag = (event: PointerEvent) => {
    if (!repositioning) return;
    const stage = event.currentTarget as HTMLElement;
    const rect = stage.getBoundingClientRect();
    stage.setPointerCapture(event.pointerId);
    drag = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      focalX: draft.focalX,
      focalY: draft.focalY,
      width: rect.width,
      height: rect.height
    };
  };
  const moveDrag = (event: PointerEvent) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    draft.focalX = clamp(
      drag.focalX + ((event.clientX - drag.x) / drag.width) * 100
    );
    draft.focalY = clamp(
      drag.focalY + ((event.clientY - drag.y) / drag.height) * 100
    );
  };
  const endDrag = (event: PointerEvent) => {
    if (drag?.pointerId === event.pointerId) drag = null;
  };
  const nudge = (x: number, y: number) => {
    draft.focalX = clamp(draft.focalX + x);
    draft.focalY = clamp(draft.focalY + y);
  };
  const stopNudge = () => {
    if (holdDelay) clearTimeout(holdDelay);
    if (holdInterval) clearInterval(holdInterval);
    holdDelay = undefined;
    holdInterval = undefined;
  };
  const startNudge = (x: number, y: number) => {
    stopNudge();
    holdDelay = setTimeout(() => {
      holdInterval = setInterval(() => nudge(x, y), 70);
    }, 300);
  };
  const close = () => {
    stopNudge();
    drag = null;
    onclose();
  };
  const save = async () => {
    if (saving) return;
    saving = true;
    message = '';
    try {
      const localizations: Record<string, string> = {
        [sourceLocale]: sourceAlt
      };
      if (targetLocale !== sourceLocale)
        localizations[targetLocale] = targetAlt;
      const response = await fetch(`/api/admin/media/${draft.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          lockVersion: draft.lockVersion,
          localizations,
          credit: draft.credit,
          creditPending: draft.creditPending,
          focalX: draft.focalX,
          focalY: draft.focalY
        })
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.message ?? t('couldNotSaveMediaDetails'));
      onsaved({
        ...draft,
        ...data.asset,
        localizations: {
          ...draft.localizations,
          ...localizations,
          ...data.asset?.localizations
        },
        filename: data.asset?.filename ?? draft.filename,
        src: data.asset?.src ?? draft.src
      });
    } catch (cause) {
      message =
        cause instanceof Error ? cause.message : t('couldNotSaveMediaDetails');
    } finally {
      saving = false;
    }
  };
</script>

<EditorDialog
  eyebrow={t('mediaDetails')}
  title={t('editAsset', { filename: draft.filename })}
  description={isVisual ? t('visualDescription') : t('documentDescription')}
  closeLabel={t('closeMediaEditor')}
  closeDisabled={saving}
  size="wide"
  onclose={close}
>
  <div class="cms-media-focus-editor">
    {#if isVisual}
      <div
        class="focal-stage"
        class:repositioning
        role="group"
        aria-label={t('visualCropPreview', {
          x: Math.round(draft.focalX),
          y: Math.round(draft.focalY)
        })}
        onpointerdown={startDrag}
        onpointermove={moveDrag}
        onpointerup={endDrag}
        onpointercancel={endDrag}
      >
        {#if isVideo}
          <video
            src={draft.src}
            muted
            playsinline
            preload="metadata"
            style:object-position={`${draft.focalX}% ${draft.focalY}%`}
          ></video>
        {:else}
          <img
            src={draft.src}
            alt=""
            style:object-position={`${draft.focalX}% ${draft.focalY}%`}
          />
        {/if}
        <span
          class="focal-marker"
          style:left={`${draft.focalX}%`}
          style:top={`${draft.focalY}%`}
          aria-hidden="true"
        ></span>
        {#if repositioning}<span class="reposition-instruction">
            <Move aria-hidden="true" />{t('repositionInstruction')}
          </span>{/if}
      </div>
      <div class="reposition-controls">
        <button
          class="button-secondary"
          class:active={repositioning}
          type="button"
          aria-pressed={repositioning}
          onclick={() => (repositioning = !repositioning)}
        >
          <Move aria-hidden="true" />{repositioning
            ? t('finishRepositioning')
            : t('repositionMedia')}
        </button>
        {#if repositioning}
          <div class="nudge-pad" aria-label={t('movePointByOnePercent')}>
            <button
              type="button"
              onpointerdown={() => startNudge(0, -1)}
              onpointerup={stopNudge}
              onpointerleave={stopNudge}
              onpointercancel={stopNudge}
              onclick={() => nudge(0, -1)}
            >
              <ArrowUp aria-hidden="true" /><span class="visually-hidden">
                {t('movePointUp')}
              </span>
            </button>
            <button
              type="button"
              onpointerdown={() => startNudge(-1, 0)}
              onpointerup={stopNudge}
              onpointerleave={stopNudge}
              onpointercancel={stopNudge}
              onclick={() => nudge(-1, 0)}
            >
              <ArrowLeft aria-hidden="true" /><span class="visually-hidden">
                {t('movePointLeft')}
              </span>
            </button>
            <output>{draft.focalX}, {draft.focalY}</output>
            <button
              type="button"
              onpointerdown={() => startNudge(1, 0)}
              onpointerup={stopNudge}
              onpointerleave={stopNudge}
              onpointercancel={stopNudge}
              onclick={() => nudge(1, 0)}
            >
              <ArrowRight aria-hidden="true" /><span class="visually-hidden">
                {t('movePointRight')}
              </span>
            </button>
            <button
              type="button"
              onpointerdown={() => startNudge(0, 1)}
              onpointerup={stopNudge}
              onpointerleave={stopNudge}
              onpointercancel={stopNudge}
              onclick={() => nudge(0, 1)}
            >
              <ArrowDown aria-hidden="true" /><span class="visually-hidden">
                {t('movePointDown')}
              </span>
            </button>
          </div>
        {/if}
      </div>
      <div class="focal-preview-row" aria-label={t('automaticCropPreviews')}>
        {#each cropPreviews as preview (preview.ratio)}
          <figure style:aspect-ratio={preview.ratio}>
            {#if isVideo}<video
                src={draft.src}
                muted
                playsinline
                preload="metadata"
                style:object-position={`${draft.focalX}% ${draft.focalY}%`}
              ></video>{:else}<img
                src={draft.src}
                alt=""
                style:object-position={`${draft.focalX}% ${draft.focalY}%`}
              />{/if}
            <figcaption>{preview.label}</figcaption>
          </figure>
        {/each}
      </div>
    {:else}
      <div class="document-modal-preview">
        <FileText aria-hidden="true" /><strong>{draft.filename}</strong>
      </div>
    {/if}

    <div class="two-column-fields">
      <div class="field">
        <label for="media-alt-source">
          {t('originalImageDescription', { language: sourceLabel })}
        </label>
        ><textarea
          id="media-alt-source"
          lang={sourceLocale}
          bind:value={sourceAlt}
          rows="3"></textarea>
      </div>
      {#if targetLocale !== sourceLocale}<div class="field">
          <label for="media-alt-target">
            {t('translationImageDescription', {
              language: targetLabel
            })}
          </label>
          ><textarea
            id="media-alt-target"
            lang={targetLocale}
            bind:value={targetAlt}
            rows="3"></textarea>
        </div>{/if}
    </div>
    <div class="field">
      <label for="media-credit">{t('attributionOptional')}</label><input
        id="media-credit"
        bind:value={draft.credit}
      />
    </div>
    {#if draft.sourceUrl}<p class="media-source-link">
        <ExternalLink aria-hidden="true" /><a
          href={draft.sourceUrl}
          target="_blank"
          rel="noopener noreferrer external"
        >
          {t('viewOriginalMediaAndLicence')}
        </a>
      </p>{/if}
    <label class="check-field">
      <input type="checkbox" bind:checked={draft.creditPending} /><span>
        {t('creditPending')}
      </span>
    </label>
    {#if isVisual}<div class="focal-coordinates">
        <label>
          {panels('keepInViewAcross')}
          <input type="range" min="0" max="100" bind:value={draft.focalX} />
          <output>{draft.focalX}%</output>
        </label><label>
          {panels('keepInViewDown')}
          <input type="range" min="0" max="100" bind:value={draft.focalY} />
          <output>{draft.focalY}%</output>
        </label>
      </div>{/if}
    <label class="field media-asset-url">
      {t('assetAddress')}<input readonly value={`/media/${draft.id}`} />
    </label>
    <p class="form-status" aria-live="polite">{message}</p>
    <div class="media-modal-actions">
      <button
        class="button-secondary"
        type="button"
        onclick={close}
        disabled={saving}
      >
        {common('cancel')}
      </button><button
        class="button-primary"
        type="button"
        onclick={save}
        disabled={saving}
      >
        <Save aria-hidden="true" />{saving
          ? common('saving')
          : t('saveMediaDetails')}
      </button>
    </div>
  </div>
</EditorDialog>
