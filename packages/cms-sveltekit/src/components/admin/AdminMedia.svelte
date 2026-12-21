<script lang="ts">
  import { enhanceForm } from '../../forms';
  import { fromAction } from 'svelte/attachments';
  import { SvelteURLSearchParams } from 'svelte/reactivity';
  import { cmsPath } from '../../kit-compat';
  import { invalidateAll } from '$app/navigation';
  import {
    Crop,
    FileText,
    ImagePlus,
    Search,
    Trash2,
    Upload,
    X
  } from '@lucide/svelte';
  import MediaEditorModal, {
    type EditableMediaAsset
  } from './MediaEditorModal.svelte';
  import MediaPicker, { type MediaPickerAsset } from './MediaPicker.svelte';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import {
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { mediaLibraryText } from './media-library.text';
  import { mediaPickerText } from './media-picker.text';

  const {
    data,
    form
  }: {
    data: Record<string, any>;
    form?: any;
  } = $props();
  const t = useInterfaceText(mediaLibraryText);
  const serverText = useServerText();
  const picker = useInterfaceText(mediaPickerText);
  const common = useInterfaceText(commonText);
  const format = useInterfaceFormat();
  const uploadFormatKeys = [
    'mimeJpeg',
    'mimePng',
    'mimeWebp',
    'mimeAvif',
    'mimeMp4Video',
    'mimeWebmVideo',
    'mimeWebvttCaptions',
    'mimeSvg',
    'mimePdf'
  ] as const;
  const uploadGuidance = $derived(
    [
      format.list(
        uploadFormatKeys.map((key) => picker(key)),
        'disjunction'
      ),
      picker('videosUpTo', { size: 100 }),
      picker('captionsUpTo', { size: 2 }),
      picker('otherFilesUpTo', { size: 25 }),
      picker('imagesUpTo', { size: 40 })
    ].join(' · ')
  );
  let editing = $state<EditableMediaAsset | null>(null);
  let openverseOpen = $state(false);
  let openverseDialog = $state<HTMLDialogElement>();
  let openverseTrigger = $state<HTMLButtonElement>();
  const countVariants = (id: string) =>
    data.variants.filter((item: any) => item.mediaId === id).length;
  const thumbnailFor = (id: string) =>
    data.variants.find(
      (item: any) =>
        item.mediaId === id &&
        item.kind === 'management' &&
        item.format === 'webp'
    );
  // Languages are named in the interface language; a site's own name is the
  // fallback for a language the browser cannot name.
  const localeName = (
    code: string,
    use: 'inline' | 'standalone' = 'inline'
  ) => {
    const name = format.languageName(code, use);
    return name === code
      ? (data.locales.find((locale: any) => locale.code === code)?.nativeName ??
          code)
      : name;
  };
  const fileTypeLabel = (mimeType: string) =>
    mimeType === 'video/mp4'
      ? picker('mimeMp4Video')
      : mimeType === 'video/webm'
        ? picker('mimeWebmVideo')
        : mimeType === 'text/vtt'
          ? picker('mimeWebvttCaptions')
          : mimeType === 'application/pdf'
            ? t('pdfDocument')
            : t('file');
  const editAsset = (asset: any) => {
    editing = {
      id: asset.id,
      filename: asset.originalFilename,
      src: `/media/${asset.id}`,
      mimeType: asset.mimeType,
      localizations: Object.fromEntries(
        data.locales.map((locale: any) => [
          locale.code,
          asset.localizations?.[locale.code] ?? ''
        ])
      ),
      credit: asset.credit ?? '',
      creditPending: Boolean(asset.creditPending),
      sourceUrl: asset.sourceUrl ?? null,
      focalX: asset.focalX ?? 50,
      focalY: asset.focalY ?? 50,
      lockVersion: asset.lockVersion
    };
  };
  const refreshLibrary = (_asset: MediaPickerAsset | EditableMediaAsset) => {
    editing = null;
    void invalidateAll();
  };
  const showModal = (node: HTMLDialogElement) => {
    node.showModal();
    return {
      destroy: () => {
        if (node.open) node.close();
      }
    };
  };
  const closeOpenverse = () => {
    if (openverseDialog?.open) openverseDialog.close();
    else openverseOpen = false;
  };
  const openverseClosed = () => {
    openverseOpen = false;
    queueMicrotask(() => openverseTrigger?.focus());
  };
  const openverseImported = (asset: MediaPickerAsset) => {
    closeOpenverse();
    refreshLibrary(asset);
  };
  const switchTarget = (event: Event) => {
    const target = (event.currentTarget as HTMLSelectElement).value;
    if (editing && !window.confirm(t('switchLanguageDiscard'))) {
      (event.currentTarget as HTMLSelectElement).value = data.targetLocale;
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.set('target', target);
    window.location.href = url.toString();
  };
  const olderAssetsHref = () => {
    const params = new SvelteURLSearchParams();
    if (data.targetLocale) params.set('target', data.targetLocale);
    if (data.query) params.set('q', data.query);
    if (data.nextCursor) params.set('cursor', data.nextCursor);
    return `?${params}`;
  };
</script>

<svelte:head>
  <title>{t('pageTitle', { site: data.siteName })}</title>
</svelte:head>

<header class="admin-page-heading">
  <div>
    <p class="eyebrow">{t('filesEyebrow')}</p>
    <h1>{picker('mediaLibrary')}</h1>
    <p>
      {t('introduction')}
    </p>
  </div>
  {#if data.targetLocales.length > 1}
    <label class="target-locale-selector">
      {t('translationLanguage')}
      <select value={data.targetLocale} onchange={switchTarget}>
        {#each data.targetLocales as target (target.code)}
          <option value={target.code}>
            {localeName(target.code, 'standalone')} ({target.code})
          </option>
        {/each}
      </select>
    </label>
  {/if}
</header>

<section
  class="editor-panel media-add-panel"
  aria-labelledby="media-add-heading"
>
  <header>
    <div>
      <p class="eyebrow">{t('addMediaEyebrow')}</p>
      <h2 id="media-add-heading">{t('addFilesHeading')}</h2>
      <p>
        {t('addIntro')}
      </p>
    </div>
    <ImagePlus aria-hidden="true" />
  </header>
  <div class="media-add-options">
    <div class="media-add-option media-upload-option">
      <div class="media-add-option-heading">
        <span><Upload aria-hidden="true" /></span>
        <div>
          <h3>{t('uploadFileHeading')}</h3>
          <p>
            {t('uploadFileHelp')}
          </p>
        </div>
      </div>
      <form
        method="POST"
        action="?/upload"
        enctype="multipart/form-data"
        {@attach enhanceForm()}
      >
        <div class="field">
          <label for="media-file">{t('chooseFile')}</label>
          <input
            id="media-file"
            name="file"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm,text/vtt,application/pdf,image/svg+xml"
            required
          />
          <p class="field-help">
            {uploadGuidance}
          </p>
        </div>
        <p class="form-status" aria-live="polite">
          {form?.message
            ? serverText({
                message: form.message,
                code: form.code,
                params: form.params
              })
            : ''}
        </p>
        <button class="button-primary" type="submit">
          <Upload aria-hidden="true" />{t('uploadSelectedFile')}
        </button>
      </form>
    </div>
    <div class="media-add-divider" aria-hidden="true">
      <span>{t('orDivider')}</span>
    </div>
    <div class="media-add-option media-openverse-launcher">
      <div class="media-add-option-heading">
        <span><Search aria-hidden="true" /></span>
        <div>
          <h3>{t('findOpenImageHeading')}</h3>
          <p>{t('findOpenImageHelp')}</p>
        </div>
      </div>
      <button
        bind:this={openverseTrigger}
        class="button-secondary"
        type="button"
        onclick={() => (openverseOpen = true)}
        aria-haspopup="dialog"
        aria-controls="openverse-search-dialog"
      >
        <Search aria-hidden="true" />{picker('searchOpenverse')}
      </button>
    </div>
  </div>
</section>

<section class="admin-section">
  <div class="section-title">
    <h2>{t('libraryHeading')}</h2>
    <span>
      {data.query
        ? t('matchingFilesOnPage', { count: data.assets.length })
        : t('filesOnPage', { count: data.assets.length })}
    </span>
  </div>
  <form class="openverse-search media-library-search" method="GET">
    {#if data.targetLocale}
      <input type="hidden" name="target" value={data.targetLocale} />
    {/if}
    <label for="admin-media-query">{picker('searchMediaLibrary')}</label>
    <div>
      <input
        id="admin-media-query"
        name="q"
        type="search"
        maxlength="120"
        value={data.query}
        placeholder={picker('searchFilenames')}
      />
      <button class="button-secondary" type="submit">
        <Search aria-hidden="true" />{picker('search')}
      </button>
    </div>
  </form>
  <div class="media-grid">
    {#each data.assets as asset (asset.id)}
      <article class="media-card">
        {#if asset.mimeType.startsWith('image/')}
          {const thumbnail = $derived(thumbnailFor(asset.id))}
          <img
            src={thumbnail
              ? `/media/${asset.id}/${thumbnail.width}.webp`
              : `/media/${asset.id}`}
            alt=""
            loading="lazy"
            width={thumbnail?.width ?? asset.width}
            height={thumbnail?.height ?? asset.height}
            style:object-position={`${asset.focalX}% ${asset.focalY}%`}
          />
        {:else if asset.mimeType.startsWith('video/')}
          <video
            src={`/media/${asset.id}`}
            aria-label={picker('previewAsset', {
              filename: asset.originalFilename
            })}
            muted
            playsinline
            preload="metadata"
          ></video>
        {:else}
          <div class="document-thumb"><FileText aria-hidden="true" /></div>
        {/if}
        {#if data.isAdmin}
          <form
            class="media-delete-form"
            method="POST"
            action="?/delete"
            {@attach enhanceForm()}
          >
            <input type="hidden" name="id" value={asset.id} />
            <input type="hidden" name="lockVersion" value={asset.lockVersion} />
            <button
              type="submit"
              onclick={(event) => {
                if (
                  !confirm(
                    t('deletePermanentlyConfirm', {
                      filename: asset.originalFilename
                    })
                  )
                ) {
                  event.preventDefault();
                }
              }}
              aria-label={t('deletePermanentlyLabel', {
                filename: asset.originalFilename
              })}
              title={common('delete')}
            >
              <Trash2 aria-hidden="true" />
            </button>
          </form>
        {/if}
        <div class="media-card-summary">
          <h3 title={asset.originalFilename}>{asset.originalFilename}</h3>
          <p>
            {asset.width && asset.height
              ? `${format.number(asset.width)} × ${format.number(asset.height)} · `
              : ''}
            {format.number(Math.round(asset.byteSize / 1024))} KB ·
            {asset.mimeType.startsWith('image/')
              ? t('variantCount', { count: countVariants(asset.id) })
              : fileTypeLabel(asset.mimeType)}
          </p>
        </div>
        <button
          class="media-card-edit"
          type="button"
          onclick={() => editAsset(asset)}
        >
          <Crop aria-hidden="true" />
          {asset.mimeType.startsWith('image/') ||
          asset.mimeType.startsWith('video/')
            ? picker('focusAndDescribe')
            : t('editDescriptions')}<span class="visually-hidden">
            : {asset.originalFilename}
          </span>
        </button>
      </article>
    {/each}
  </div>
  {#if data.hasMore}
    <nav class="openverse-pagination" aria-label={picker('mediaLibraryPages')}>
      <a
        class="button-secondary"
        href={cmsPath(('/admin/media' + olderAssetsHref()) as `/${string}`)}
      >
        {picker('loadOlderMedia')}
      </a>
    </nav>
  {/if}
</section>

{#if editing}
  <MediaEditorModal
    asset={editing}
    sourceLocale={data.primaryLocale}
    targetLocale={data.targetLocale ?? data.primaryLocale}
    sourceName={localeName(data.primaryLocale)}
    targetName={localeName(data.targetLocale ?? data.primaryLocale)}
    onclose={() => (editing = null)}
    onsaved={refreshLibrary}
  />
{/if}

{#if openverseOpen}
  <dialog
    id="openverse-search-dialog"
    bind:this={openverseDialog}
    {@attach fromAction(showModal)}
    class="media-openverse-dialog"
    aria-labelledby="openverse-dialog-heading"
    onclose={openverseClosed}
    onclick={(event) => {
      if (event.target === event.currentTarget) closeOpenverse();
    }}
  >
    <div class="media-openverse-modal">
      <header>
        <div class="media-openverse-title">
          <span><Search aria-hidden="true" /></span>
          <div>
            <p class="eyebrow">{t('openImageSearchEyebrow')}</p>
            <h2 id="openverse-dialog-heading">{picker('searchOpenverse')}</h2>
            <p>{t('openverseImportHelp')}</p>
          </div>
        </div>
        <button type="button" onclick={closeOpenverse}>
          <X aria-hidden="true" />
          <span class="visually-hidden">{t('closeOpenverseSearch')}</span>
        </button>
      </header>
      <div class="media-openverse-body">
        <MediaPicker
          mode="openverse-import"
          onchoose={openverseImported}
          sourceLocale={data.primaryLocale}
          targetLocale={data.targetLocale ?? data.primaryLocale}
          locales={data.locales}
        />
      </div>
    </div>
  </dialog>
{/if}
