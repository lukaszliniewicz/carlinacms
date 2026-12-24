<script lang="ts">
  /**
   * One structured field value of any kind except rich text, which
   * `StructuredFieldControl` adds. Data block forms use this control
   * directly, so the rich-text editor never imports itself.
   */
  import { Image as ImageIcon, X } from '@lucide/svelte';
  import type {
    EditableCollectionItemFieldDefinition,
    EditableMediaFieldDefinition,
    EditableRichTextFieldDefinition,
    StructuredContentValidationIssue,
    StructuredLinkValue,
    StructuredMediaValue,
    StructuredReferenceValue
  } from '@carlinacms/core/editable-surfaces';
  import {
    isStructuredReferenceValue,
    referenceKey
  } from '@carlinacms/core/editable-surfaces';
  import type { SiteLocale } from '@carlinacms/core/content-types';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import { useInterfaceText } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import MediaPickerDialog from './MediaPickerDialog.svelte';
  import type { MediaPickerAsset } from './MediaPicker.svelte';
  import { structuredContentText } from './structured-content.text';

  const t = useInterfaceText(structuredContentText);
  const tc = useInterfaceText(commonText);

  const {
    definition,
    value,
    disabled = false,
    locale = 'en',
    sourceLocale = locale,
    locales = [],
    compact = false,
    issues = [],
    describedBy,
    onchange
  }: {
    definition: Exclude<
      EditableCollectionItemFieldDefinition,
      EditableRichTextFieldDefinition
    >;
    value: unknown;
    disabled?: boolean;
    locale?: string;
    sourceLocale?: string;
    locales?: SiteLocale[];
    compact?: boolean;
    /** Validation issues reported for this field. */
    issues?: readonly StructuredContentValidationIssue[];
    /** Id of the message that explains the issues. */
    describedBy?: string;
    onchange: (value: unknown) => void;
  } = $props();

  // Each issue code marks the control it is about, so assistive technology
  // announces the right input as invalid rather than the whole field.
  const issueCodes = $derived(new Set(issues.map((issue) => issue.code)));
  const invalid = $derived(issues.length > 0 || undefined);
  const otherIssue = (...handled: string[]) =>
    [...issueCodes].some((code) => !handled.includes(code)) || undefined;
  const linkLabelInvalid = $derived(
    issueCodes.has('link_label_missing') || undefined
  );
  const linkHrefInvalid = $derived(otherIssue('link_label_missing'));
  const mediaAltInvalid = $derived(
    issueCodes.has('media_alt_missing') || undefined
  );
  const mediaFocalInvalid = $derived(
    issueCodes.has('invalid_media_focal_point') || undefined
  );

  let mediaPickerOpen = $state(false);
  const textValue = $derived(typeof value === 'string' ? value : '');
  // An unset number shows as blank and stays unset until one is entered.
  const numberValue = $derived(typeof value === 'number' ? value : '');
  const linkValue = $derived(
    value && typeof value === 'object'
      ? (value as StructuredLinkValue)
      : { href: '', label: '' }
  );
  const mediaValue = $derived(
    value && typeof value === 'object'
      ? (value as StructuredMediaValue)
      : {
          mediaId: '',
          alt: '',
          decorative: false,
          focalX: 50,
          focalY: 50
        }
  );

  const updateLink = (change: Partial<StructuredLinkValue>) =>
    onchange({ ...linkValue, ...change });
  const updateMedia = (change: Partial<StructuredMediaValue>) =>
    onchange({ ...mediaValue, ...change });
  const chooseMedia = (asset: MediaPickerAsset) => {
    updateMedia({
      mediaId: asset.id,
      mediaKind: asset.mimeType?.startsWith('video/')
        ? 'video'
        : asset.mimeType?.startsWith('audio/')
          ? 'audio'
          : asset.mimeType?.startsWith('image/') || !asset.mimeType
            ? 'image'
            : 'document',
      alt: mediaValue.alt ?? asset.localizations[locale] ?? '',
      focalX: asset.focalX,
      focalY: asset.focalY
    });
  };
  // A reference offers the pages and records its targets name, in the
  // language being edited, loaded once per field and language.
  type ReferenceOption = {
    value: StructuredReferenceValue;
    title: string;
    group: string;
    groupKey: string;
    published: boolean;
  };
  let referenceOptions = $state<ReferenceOption[]>();
  let referenceProblem = $state('');
  const referenceTargets = $derived(
    definition.kind === 'reference'
      ? definition.targets
          .map((target) =>
            target.type === 'page' ? 'page' : `record:${target.collection}`
          )
          .join(',')
      : ''
  );
  $effect(() => {
    if (!referenceTargets) return;
    const controller = new AbortController();
    referenceOptions = undefined;
    referenceProblem = '';
    const query = new URLSearchParams({ locale, targets: referenceTargets });
    fetch(`/api/admin/reference-targets?${query}`, {
      signal: controller.signal
    })
      .then(async (response) => {
        // An ended session answers with the sign-in page, not JSON.
        if (!response.headers.get('content-type')?.includes('json'))
          throw new Error(t('referenceSignIn'));
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.message ?? t('referenceLoadFailed'));
        referenceOptions = data.options as ReferenceOption[];
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        referenceProblem =
          error instanceof Error ? error.message : t('referenceLoadFailed');
      });
    return () => controller.abort();
  });
  const referenceValue = $derived(
    isStructuredReferenceValue(value) ? value : undefined
  );
  // Grouped by a stable key; the translated label is only shown.
  const referenceGroups = $derived.by(() => {
    const groups: { key: string; label: string; options: ReferenceOption[] }[] =
      [];
    for (const option of referenceOptions ?? []) {
      const group = groups.find((entry) => entry.key === option.groupKey);
      if (group) group.options.push(option);
      else
        groups.push({
          key: option.groupKey,
          label: option.group === 'page' ? t('referencePage') : option.group,
          options: [option]
        });
    }
    return groups;
  });
  // A stored target missing from the list (removed, or past the list's
  // limit) stays selected rather than silently changing.
  const referenceUnlisted = $derived(
    referenceValue &&
      referenceOptions &&
      !referenceOptions.some(
        (option) => referenceKey(option.value) === referenceKey(referenceValue)
      )
  );
  const chooseReference = (key: string) =>
    onchange(
      key
        ? (referenceOptions?.find(
            (option) => referenceKey(option.value) === key
          )?.value ??
            referenceValue ??
            null)
        : null
    );

  const acceptedMimeTypes = $derived(
    (definition.kind === 'media' && definition.acceptedKinds?.length
      ? definition.acceptedKinds
      : (['image'] as const)
    ).flatMap(
      (
        kind: NonNullable<EditableMediaFieldDefinition['acceptedKinds']>[number]
      ) =>
        kind === 'image'
          ? ['image/jpeg', 'image/png', 'image/webp', 'image/avif']
          : kind === 'video'
            ? ['video/mp4', 'video/webm']
            : kind === 'audio'
              ? ['audio/mpeg', 'audio/ogg', 'audio/wav']
              : ['application/pdf']
    )
  );
</script>

{#if definition.kind === 'text'}
  {#if definition.multiline}
    <textarea
      aria-label={definition.label}
      aria-invalid={invalid}
      aria-describedby={describedBy}
      rows={compact ? 2 : 4}
      value={textValue}
      minlength={definition.minLength}
      maxlength={definition.maxLength}
      required={definition.required}
      {disabled}
      oninput={(event) => onchange(event.currentTarget.value)}></textarea>
  {:else}
    <input
      aria-label={definition.label}
      aria-invalid={invalid}
      aria-describedby={describedBy}
      type="text"
      value={textValue}
      minlength={definition.minLength}
      maxlength={definition.maxLength}
      required={definition.required}
      {disabled}
      oninput={(event) => onchange(event.currentTarget.value)}
    />
  {/if}
{:else if definition.kind === 'link'}
  <div class="structured-link-fields">
    <label>
      <span>{t('linkDestination')}</span>
      <input
        type="text"
        value={linkValue.href}
        aria-invalid={linkHrefInvalid}
        aria-describedby={describedBy}
        placeholder={t('linkDestinationPlaceholder')}
        required={definition.required}
        {disabled}
        oninput={(event) => updateLink({ href: event.currentTarget.value })}
      />
    </label>
    <label>
      <span>{t('linkLabel')}</span>
      <input
        type="text"
        value={linkValue.label ?? ''}
        aria-invalid={linkLabelInvalid}
        aria-describedby={describedBy}
        required={definition.requireLabel && Boolean(linkValue.href)}
        {disabled}
        oninput={(event) => updateLink({ label: event.currentTarget.value })}
      />
    </label>
  </div>
{:else if definition.kind === 'media'}
  <div class="structured-media-field">
    {#if mediaValue.mediaId}
      <figure>
        {#if mediaValue.mediaKind === 'video'}
          <video
            src={`/media/${mediaValue.mediaId}`}
            aria-label={mediaValue.alt || t('selectedVideoPreview')}
            muted
            playsinline
            preload="metadata"
            style={`object-position:${mediaValue.focalX ?? 50}% ${mediaValue.focalY ?? 50}%`}
          ></video>
        {:else}
          <img
            src={`/media/${mediaValue.mediaId}`}
            alt=""
            style={`object-position:${mediaValue.focalX ?? 50}% ${mediaValue.focalY ?? 50}%`}
          />
        {/if}
        <figcaption>{mediaValue.mediaId}</figcaption>
      </figure>
    {:else}
      <div class="structured-media-placeholder">
        <ImageIcon aria-hidden="true" />
        <span>{t('noMediaSelected')}</span>
      </div>
    {/if}
    {#if !disabled}
      <div class="structured-media-actions">
        <button
          class="button-secondary"
          type="button"
          aria-haspopup="dialog"
          aria-describedby={describedBy}
          onclick={() => (mediaPickerOpen = true)}
        >
          <ImageIcon aria-hidden="true" />
          {mediaValue.mediaId ? t('changeMedia') : t('chooseMedia')}
        </button>
        {#if mediaValue.mediaId}
          <button
            class="button-secondary"
            type="button"
            onclick={() => onchange(undefined)}
          >
            <X aria-hidden="true" />{tc('remove')}
          </button>
        {/if}
      </div>
    {/if}
    {#if definition.acceptedKinds?.some((kind) => kind === 'image' || kind === 'video') || !definition.acceptedKinds?.length}
      <label>
        <span>
          {mediaValue.mediaKind === 'video'
            ? t('videoDescriptionLabel')
            : t('imageDescriptionLabel')}
        </span>
        <textarea
          rows="2"
          value={mediaValue.alt ?? ''}
          aria-invalid={mediaAltInvalid}
          aria-describedby={describedBy}
          required={definition.requireAlt &&
            !mediaValue.decorative &&
            Boolean(mediaValue.mediaId)}
          disabled={disabled || mediaValue.decorative}
          oninput={(event) => updateMedia({ alt: event.currentTarget.value })}
        ></textarea>
      </label>
      {#if mediaValue.mediaKind !== 'video'}<label class="check-field">
          <input
            type="checkbox"
            checked={Boolean(mediaValue.decorative)}
            {disabled}
            onchange={(event) =>
              updateMedia({ decorative: event.currentTarget.checked })}
          />
          <span>{t('decorativeMedia')}</span>
        </label>{/if}
      <div class="structured-focal-fields">
        <label>
          <span>{t('horizontalFocus')}</span>
          <input
            type="range"
            min="0"
            max="100"
            value={mediaValue.focalX ?? 50}
            aria-invalid={mediaFocalInvalid}
            {disabled}
            oninput={(event) =>
              updateMedia({ focalX: Number(event.currentTarget.value) })}
          />
        </label>
        <label>
          <span>{t('verticalFocus')}</span>
          <input
            type="range"
            min="0"
            max="100"
            value={mediaValue.focalY ?? 50}
            aria-invalid={mediaFocalInvalid}
            {disabled}
            oninput={(event) =>
              updateMedia({ focalY: Number(event.currentTarget.value) })}
          />
        </label>
      </div>
    {/if}
    {#if mediaPickerOpen && !disabled}
      <MediaPickerDialog
        title={mediaValue.mediaId ? t('changeMedia') : t('chooseMedia')}
        description={t('mediaPickerDescription')}
        onchoose={chooseMedia}
        onclose={() => (mediaPickerOpen = false)}
        selectedIds={mediaValue.mediaId ? [mediaValue.mediaId] : []}
        {sourceLocale}
        targetLocale={locale}
        {locales}
        {acceptedMimeTypes}
      />
    {/if}
  </div>
{:else if definition.kind === 'number'}
  <input
    aria-label={definition.label}
    aria-invalid={invalid}
    aria-describedby={describedBy}
    type="number"
    value={numberValue}
    min={definition.minimum}
    max={definition.maximum}
    step={definition.integer ? 1 : definition.step}
    required={definition.required}
    {disabled}
    oninput={(event) => {
      const entered = event.currentTarget.value;
      onchange(entered === '' ? undefined : Number(entered));
    }}
  />
{:else if definition.kind === 'boolean'}
  <label class="check-field structured-boolean-field">
    <input
      type="checkbox"
      checked={Boolean(value)}
      aria-invalid={invalid}
      aria-describedby={describedBy}
      {disabled}
      onchange={(event) => onchange(event.currentTarget.checked)}
    />
    <span>{definition.label}</span>
  </label>
{:else if definition.kind === 'reference'}
  <div class="structured-reference-field">
    <select
      aria-label={definition.label}
      aria-invalid={invalid}
      aria-describedby={describedBy}
      aria-busy={!referenceOptions && !referenceProblem}
      value={referenceValue ? referenceKey(referenceValue) : ''}
      required={definition.required}
      disabled={disabled || !referenceOptions}
      onchange={(event) => chooseReference(event.currentTarget.value)}
    >
      {#if !referenceOptions && !referenceProblem}
        <option value={referenceValue ? referenceKey(referenceValue) : ''}>
          {t('referenceLoading')}
        </option>
      {:else}
        <option value="">{t('referenceNone')}</option>
        {#if referenceUnlisted && referenceValue}
          <option value={referenceKey(referenceValue)}>
            {t('referenceUnknown')}
          </option>
        {/if}
        {#each referenceGroups as group (group.key)}
          <optgroup label={group.label}>
            {#each group.options as option (referenceKey(option.value))}
              <option value={referenceKey(option.value)}>
                {option.published
                  ? option.title
                  : t('referenceDraft', { title: option.title })}
              </option>
            {/each}
          </optgroup>
        {/each}
      {/if}
    </select>
    {#if referenceProblem}
      <p class="structured-reference-problem" role="alert">
        {referenceProblem}
      </p>
    {/if}
  </div>
{:else if definition.kind === 'enum'}
  <select
    aria-label={definition.label}
    aria-invalid={invalid}
    aria-describedby={describedBy}
    value={textValue}
    required={definition.required}
    {disabled}
    onchange={(event) => onchange(event.currentTarget.value)}
  >
    {#each definition.options as option (option.value)}
      <option value={option.value}>{option.label}</option>
    {/each}
  </select>
{/if}

<style>
  .structured-link-fields,
  .structured-focal-fields {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
  }
  label {
    display: grid;
    gap: 0.35rem;
  }
  label > span {
    font-size: 0.8125rem;
    font-weight: 600;
  }
  .structured-media-field {
    display: grid;
    gap: 0.75rem;
  }
  .structured-media-field figure {
    align-items: center;
    display: flex;
    gap: 0.75rem;
    margin: 0;
  }
  .structured-media-field figure :is(img, video) {
    aspect-ratio: 4 / 3;
    border-radius: var(--cms-admin-radius-small);
    object-fit: cover;
    width: 7rem;
  }
  .structured-media-placeholder {
    align-items: center;
    border: 1px dashed currentColor;
    border-radius: var(--cms-admin-radius-small);
    display: flex;
    gap: 0.5rem;
    min-height: 5rem;
    opacity: 0.7;
    padding: 0.75rem;
  }
  .structured-media-placeholder :global(svg),
  .structured-media-actions :global(svg) {
    height: 1rem;
    width: 1rem;
  }
  .structured-reference-field {
    display: grid;
    gap: 0.35rem;
  }
  .structured-reference-problem {
    font-size: 0.82rem;
    margin: 0;
  }
  .structured-media-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
</style>
