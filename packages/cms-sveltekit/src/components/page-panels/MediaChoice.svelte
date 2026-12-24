<script lang="ts" module>
  export interface MediaChoiceValue {
    mediaId: string | null;
    src?: string;
    alt: string;
    decorative?: boolean;
    focalX?: number;
    focalY?: number;
  }

  export interface MediaChoiceChange extends Partial<MediaChoiceValue> {
    /** Set when a new item is chosen. */
    mediaKind?: 'image' | 'video' | 'audio' | 'document';
  }

  /** What the choice says about its media, written whole by the host. */
  export interface MediaChoiceText {
    empty: string;
    choose: string;
    replace: string;
    remove: string;
  }

  /** The form names of the parts a host posts; a part without one is not posted. */
  export interface MediaChoiceNames {
    mediaId?: string;
    alt?: string;
    decorative?: string;
    focalX?: string;
    focalY?: string;
  }
</script>

<script lang="ts">
  import { ImagePlus, Trash2 } from '@lucide/svelte';
  import { tick } from 'svelte';
  import MediaPicker, {
    type MediaPickerAsset
  } from '../admin/MediaPicker.svelte';
  import MediaPickerDialog from '../admin/MediaPickerDialog.svelte';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { pagePanelsText } from './page-panels.text';
  import type { PanelMediaOptions } from './types';

  const {
    text,
    value,
    names = {},
    altLabel,
    altHelp,
    altMaxLength = 500,
    altPlaceholder,
    describe = true,
    decorative = false,
    focus = false,
    mediaIssues = [],
    altIssues = [],
    acceptedMimeTypes,
    media,
    readonly = false,
    onchange,
    onremove
  }: {
    text: MediaChoiceText;
    value: MediaChoiceValue;
    names?: MediaChoiceNames;
    altLabel?: string;
    altHelp?: string;
    altMaxLength?: number;
    /** What the page uses for an empty description. */
    altPlaceholder?: string;
    /** Shows the description; off where another view edits it. */
    describe?: boolean;
    /** Offers "decorative only", which needs no description. */
    decorative?: boolean;
    /** Offers the point that stays in view when the image is cropped. */
    focus?: boolean;
    mediaIssues?: readonly string[];
    altIssues?: readonly string[];
    acceptedMimeTypes?: readonly string[];
    media: PanelMediaOptions;
    readonly?: boolean;
    onchange: (change: MediaChoiceChange) => void;
    /** Removes the media; by default the choice is simply cleared. */
    onremove?: () => void;
  } = $props();

  const t = useInterfaceText(pagePanelsText);
  const format = useInterfaceFormat();
  const uid = $props.id();
  const shownAltLabel = $derived(altLabel ?? t('imageDescription'));
  const altId = `${uid}-alt`;
  const altIssueId = `${uid}-alt-issues`;
  const altHelpId = `${uid}-alt-help`;
  const mediaIssueId = `${uid}-media-issues`;
  let choosing = $state(false);

  const kindOf = (mimeType?: string): MediaChoiceChange['mediaKind'] =>
    mimeType?.startsWith('video/')
      ? 'video'
      : mimeType?.startsWith('audio/')
        ? 'audio'
        : mimeType?.startsWith('image/') || !mimeType
          ? 'image'
          : 'document';
  const choose = (asset: MediaPickerAsset) => {
    // A description belongs to its image: a different image brings the
    // library's description, or none, for the editor to write.
    const same = asset.id === value.mediaId;
    onchange({
      mediaId: asset.id,
      src: asset.src,
      mediaKind: kindOf(asset.mimeType),
      focalX: asset.focalX,
      focalY: asset.focalY,
      alt: same ? value.alt : (asset.localizations[media.locale] ?? ''),
      ...(same ? {} : { decorative: false })
    });
  };
  let chooseButton = $state<HTMLButtonElement>();
  const remove = async () => {
    if (onremove) onremove();
    else onchange({ mediaId: null, src: undefined });
    // The pressed button goes with the image; the way to choose one stays.
    await tick();
    if (!document.activeElement || document.activeElement === document.body)
      chooseButton?.focus();
  };
  // A description with a problem is shown even without media, beside it.
  const showAlt = $derived(
    describe && (Boolean(value.mediaId) || altIssues.length > 0)
  );
  const shownAltHelp = $derived(
    value.decorative ? t('decorativeAltHelp') : altHelp
  );
  const describedBy = $derived(
    [altIssues.length ? altIssueId : '', shownAltHelp ? altHelpId : '']
      .filter(Boolean)
      .join(' ') || undefined
  );
</script>

<div class="media-choice" lang={format.language}>
  {#if !value.mediaId}
    <!-- Without media the details are hidden, but a form still posts them,
         so they are there again when an image is chosen. -->
    {#if names.alt && describe && !showAlt}<input
        type="hidden"
        name={names.alt}
        value={value.alt}
      />{/if}
    {#if names.decorative && value.decorative}<input
        type="hidden"
        name={names.decorative}
        value="true"
      />{/if}
    {#if names.focalX}<input
        type="hidden"
        name={names.focalX}
        value={value.focalX ?? 50}
      />{/if}
    {#if names.focalY}<input
        type="hidden"
        name={names.focalY}
        value={value.focalY ?? 50}
      />{/if}
  {/if}
  {#if mediaIssues.length}
    <div class="media-choice-issues" id={mediaIssueId} role="alert">
      {#each mediaIssues as issue, index (index)}<p>{issue}</p>{/each}
    </div>
  {/if}
  <div class="media-choice-current" data-editor-field={names.mediaId}>
    {#if value.mediaId && value.src}
      <img
        src={value.src}
        alt=""
        style:object-position={`${value.focalX ?? 50}% ${value.focalY ?? 50}%`}
      />
    {:else}
      <span class="media-choice-empty">{text.empty}</span>
    {/if}
    {#if !readonly}
      <div class="media-choice-actions">
        {#if media.picker === 'dialog'}
          <button
            bind:this={chooseButton}
            class="button-secondary"
            type="button"
            aria-describedby={mediaIssues.length ? mediaIssueId : undefined}
            onclick={() => (choosing = true)}
          >
            <ImagePlus aria-hidden="true" />{value.mediaId
              ? text.replace
              : text.choose}
          </button>
        {/if}
        {#if value.mediaId}
          <button class="button-secondary" type="button" onclick={remove}>
            <Trash2 aria-hidden="true" />{text.remove}
          </button>
        {/if}
      </div>
    {/if}
  </div>

  {#if showAlt}
    <div class="media-choice-field" data-editor-field={names.alt}>
      <label for={altId}>{shownAltLabel}</label>
      {#if altIssues.length}
        <div class="media-choice-issues" id={altIssueId} role="alert">
          {#each altIssues as issue, index (index)}<p>{issue}</p>{/each}
        </div>
      {/if}
      <!-- Read-only rather than disabled while decorative, so a form still
           posts the description and unticking brings it back. -->
      <textarea
        id={altId}
        name={names.alt}
        rows="2"
        maxlength={altMaxLength}
        value={value.alt}
        placeholder={altPlaceholder}
        readonly={readonly || value.decorative}
        aria-invalid={altIssues.length ? 'true' : undefined}
        aria-describedby={describedBy}
        oninput={(event) => onchange({ alt: event.currentTarget.value })}
      ></textarea>
      {#if shownAltHelp}<p class="media-choice-help" id={altHelpId}>
          {shownAltHelp}
        </p>{/if}
    </div>
  {/if}
  {#if value.mediaId}
    {#if decorative}
      <label class="media-choice-check">
        <input
          type="checkbox"
          name={names.decorative}
          value="true"
          checked={value.decorative}
          disabled={readonly}
          onchange={(event) =>
            onchange({ decorative: event.currentTarget.checked })}
        /><span>{t('decorativeOnly')}</span>
      </label>
    {/if}
    {#if focus}
      <div class="media-choice-focus">
        <label>
          {t('keepInViewAcross')}
          <input
            type="range"
            name={names.focalX}
            min="0"
            max="100"
            value={value.focalX ?? 50}
            disabled={readonly}
            oninput={(event) =>
              onchange({ focalX: Number(event.currentTarget.value) })}
          /> <output>{value.focalX ?? 50}%</output>
        </label><label>
          {t('keepInViewDown')}
          <input
            type="range"
            name={names.focalY}
            min="0"
            max="100"
            value={value.focalY ?? 50}
            disabled={readonly}
            oninput={(event) =>
              onchange({ focalY: Number(event.currentTarget.value) })}
          /> <output>{value.focalY ?? 50}%</output>
        </label>
      </div>
    {/if}
  {/if}

  {#if media.picker === 'inline' && !readonly}
    <MediaPicker
      onchoose={choose}
      selectedIds={value.mediaId ? [value.mediaId] : []}
      sourceLocale={media.sourceLocale}
      targetLocale={media.locale}
      locales={[...(media.locales ?? [])]}
      {acceptedMimeTypes}
      compact
    />
  {/if}
</div>

{#if choosing}
  <MediaPickerDialog
    title={value.mediaId ? text.replace : text.choose}
    selectedIds={value.mediaId ? [value.mediaId] : []}
    sourceLocale={media.sourceLocale}
    targetLocale={media.locale}
    locales={[...(media.locales ?? [])]}
    {acceptedMimeTypes}
    onchoose={choose}
    onclose={() => (choosing = false)}
  />
{/if}

<style>
  .media-choice {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
  }

  .media-choice-current {
    display: grid;
    gap: 0.6rem;
  }

  .media-choice-current img {
    inline-size: 100%;
    max-block-size: 11rem;
    border-radius: var(--cms-admin-radius-small, 0.45rem);
    object-fit: cover;
  }

  .media-choice-empty {
    display: grid;
    min-block-size: 4.5rem;
    place-items: center;
    border: 1px dashed var(--cms-admin-line);
    border-radius: var(--cms-admin-radius-small, 0.45rem);
    color: var(--cms-admin-muted);
    font-size: 0.85rem;
  }

  .media-choice-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .media-choice-field {
    display: grid;
    gap: 0.35rem;
  }

  .media-choice-field label {
    font-size: 0.82rem;
    font-weight: 600;
  }

  textarea {
    inline-size: 100%;
    padding: 0.6rem 0.65rem;
    border: 1px solid var(--cms-admin-line);
    border-radius: var(--cms-admin-radius-small, 0.45rem);
    color: var(--cms-admin-ink);
    background: var(--cms-admin-panel);
    font: inherit;
    resize: vertical;
  }

  textarea[readonly] {
    border-style: dashed;
    color: var(--cms-admin-muted);
    background: transparent;
  }

  textarea[aria-invalid='true'] {
    border-color: var(--cms-admin-danger);
  }

  .media-choice-check {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    font-size: 0.88rem;
  }

  .media-choice-focus {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
    gap: 0.75rem;
    font-size: 0.82rem;
  }

  .media-choice-focus label {
    display: grid;
    gap: 0.25rem;
  }

  .media-choice-focus output {
    color: var(--cms-admin-muted);
    font-variant-numeric: tabular-nums;
  }

  .media-choice-issues {
    display: grid;
    gap: 0.2rem;
    padding-inline-start: 0.65rem;
    border-inline-start: 3px solid var(--cms-admin-danger);
    color: var(--cms-admin-danger);
    font-size: 0.85rem;
    font-weight: 650;
  }

  .media-choice-issues p,
  .media-choice-help {
    margin: 0;
  }

  .media-choice-help {
    color: var(--cms-admin-muted);
    font-size: 0.8125rem;
  }
</style>
