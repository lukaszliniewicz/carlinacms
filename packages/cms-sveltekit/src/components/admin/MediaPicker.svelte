<script lang="ts">
  import { SvelteURLSearchParams } from 'svelte/reactivity';
  import { onMount, untrack } from 'svelte';
  import {
    ArrowLeft,
    ArrowRight,
    Check,
    Crop,
    ExternalLink,
    FileText,
    Images,
    KeyRound,
    LoaderCircle,
    Search,
    Upload
  } from '@lucide/svelte';
  import MediaEditorModal from './MediaEditorModal.svelte';
  import type { SiteLocale } from '@carlinacms/core/content-types';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import type { InterfaceTextKey } from '@carlinacms/sveltekit/i18n/interface-text';
  import {
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { mediaPickerText } from './media-picker.text';

  const t = useInterfaceText(mediaPickerText);
  const serverText = useServerText();
  const common = useInterfaceText(commonText);
  const format = useInterfaceFormat();

  export type MediaPickerAsset = {
    id: string;
    filename: string;
    mimeType?: string;
    width?: number | null;
    height?: number | null;
    src: string;
    thumbnail?: string;
    localizations: Record<string, string>;
    credit?: string | null;
    creditPending?: boolean;
    sourceUrl?: string | null;
    focalX: number;
    focalY: number;
    lockVersion: number;
  };

  type OpenverseImage = {
    id: string;
    title: string;
    creator: string;
    creatorUrl: string | null;
    licence: string;
    licenceUrl: string | null;
    landingUrl: string;
    width: number | null;
    height: number | null;
    attribution: string;
    thumbnail: string;
    imageUrl: string;
  };

  type OpenverseApiImage = {
    id?: unknown;
    title?: unknown;
    creator?: unknown;
    creator_url?: unknown;
    license?: unknown;
    license_version?: unknown;
    license_url?: unknown;
    foreign_landing_url?: unknown;
    url?: unknown;
    width?: unknown;
    height?: unknown;
    attribution?: unknown;
  };

  const defaultAcceptedMimeTypes = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/avif'
  ] as const;
  const mimeLabels: Record<string, InterfaceTextKey<typeof mediaPickerText>> = {
    'image/jpeg': 'mimeJpeg',
    'image/png': 'mimePng',
    'image/webp': 'mimeWebp',
    'image/avif': 'mimeAvif',
    'image/svg+xml': 'mimeSvg',
    'video/mp4': 'mimeMp4Video',
    'video/webm': 'mimeWebmVideo',
    'text/vtt': 'mimeWebvttCaptions',
    'application/pdf': 'mimePdf'
  };

  const {
    onchoose,
    selectedIds = [],
    allowMultiple = false,
    compact = false,
    mode = 'picker',
    sourceLocale = 'en',
    targetLocale = sourceLocale,
    locales = [],
    acceptedMimeTypes = defaultAcceptedMimeTypes
  }: {
    onchoose: (asset: MediaPickerAsset) => void;
    selectedIds?: string[];
    allowMultiple?: boolean;
    compact?: boolean;
    mode?: 'picker' | 'openverse-import';
    sourceLocale?: string;
    targetLocale?: string;
    locales?: SiteLocale[];
    acceptedMimeTypes?: readonly string[];
  } = $props();
  const localeName = (code: string) =>
    locales.find((locale) => locale.code === code)?.nativeName ??
    format.languageName(code);

  let assets = $state<MediaPickerAsset[]>([]);
  let loading = $state(true);
  let loadingMore = $state(false);
  let libraryQuery = $state('');
  let nextCursor = $state<string | null>(null);
  let uploading = $state(false);
  let message = $state('');
  let messageIsError = $state(false);
  let editing = $state<MediaPickerAsset | null>(null);
  let fileInput = $state<HTMLInputElement>();
  let source = $state<'library' | 'openverse'>(
    untrack(() => mode) === 'openverse-import' ? 'openverse' : 'library'
  );
  let openverseQuery = $state('');
  let openverseResults = $state<OpenverseImage[]>([]);
  let openverseLoading = $state(false);
  let openverseMessage = $state('');
  let openversePage = $state(1);
  let openversePageCount = $state(1);
  let openverseResultCount = $state(0);
  let openverseClientId = $state('');
  let openverseClientSecret = $state('');
  let credentialSource = $state<'anonymous' | 'provided' | 'server'>(
    'anonymous'
  );
  let importingId = $state<string | null>(null);
  const acceptedMimeTypeSet = $derived(new Set(acceptedMimeTypes));
  const compatibleAssets = $derived(
    assets.filter(
      (asset) => !asset.mimeType || acceptedMimeTypeSet.has(asset.mimeType)
    )
  );
  const fileAccept = $derived(acceptedMimeTypes.join(','));
  const acceptsImages = $derived(
    acceptedMimeTypes.some((mimeType) => mimeType.startsWith('image/'))
  );
  const uploadGuidance = $derived(
    [
      acceptedMimeTypes.length
        ? format.list(
            acceptedMimeTypes.map((mimeType) => {
              const label = mimeLabels[mimeType];
              return label ? t(label) : mimeType;
            }),
            'disjunction'
          )
        : t('mimeImage'),
      ...(acceptedMimeTypes.some((mimeType) => mimeType.startsWith('video/'))
        ? [t('videosUpTo', { size: 100 })]
        : []),
      ...(acceptedMimeTypeSet.has('text/vtt')
        ? [t('captionsUpTo', { size: 2 })]
        : []),
      ...(acceptedMimeTypes.some(
        (mimeType) => !mimeType.startsWith('video/') && mimeType !== 'text/vtt'
      )
        ? [t('otherFilesUpTo', { size: 25 })]
        : []),
      ...(acceptedMimeTypeSet.has('image/svg+xml')
        ? [t('svgGuidance')]
        : acceptsImages
          ? [t('imagesUpTo', { size: 40 })]
          : [])
    ].join(' · ')
  );

  const load = async (append = false) => {
    if (append && !nextCursor) return;
    if (append) loadingMore = true;
    else loading = true;
    // A failure from an earlier load does not outlast the next attempt.
    if (messageIsError) {
      message = '';
      messageIsError = false;
    }
    try {
      const params = new SvelteURLSearchParams();
      if (libraryQuery.trim()) params.set('q', libraryQuery.trim());
      for (const mimeType of acceptedMimeTypes) {
        params.append('mime', mimeType);
      }
      if (append && nextCursor) params.set('cursor', nextCursor);
      const response = await fetch(
        `/api/admin/media${params.size ? `?${params}` : ''}`
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? t('couldNotLoadMedia'));
      assets = append
        ? [
            ...assets,
            ...data.assets.filter(
              (asset: MediaPickerAsset) =>
                !assets.some((current) => current.id === asset.id)
            )
          ]
        : data.assets;
      nextCursor = data.nextCursor ?? null;
    } catch (cause) {
      message = cause instanceof Error ? cause.message : t('couldNotLoadMedia');
      messageIsError = true;
    } finally {
      loading = false;
      loadingMore = false;
    }
  };

  const upload = async () => {
    const file = fileInput?.files?.[0];
    if (!file) return;
    uploading = true;
    message = '';
    messageIsError = false;
    try {
      const body = new FormData();
      body.set('file', file);
      const response = await fetch('/api/admin/media', {
        method: 'POST',
        body
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(
          data.message
            ? serverText({ message: data.message, code: data.code })
            : t('uploadFailed')
        );
      }
      assets = [
        data.asset,
        ...assets.filter((asset) => asset.id !== data.asset.id)
      ];
      message = serverText({ message: data.message, code: data.code });
      messageIsError = false;
      if (fileInput) fileInput.value = '';
    } catch (cause) {
      message = cause instanceof Error ? cause.message : t('uploadFailed');
      messageIsError = true;
    } finally {
      uploading = false;
    }
  };

  /* eslint-disable no-control-regex -- Intentionally normalize control bytes in provider text. */
  const openverseText = (value: unknown, maximum: number) =>
    String(value ?? '')
      .normalize('NFC')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maximum);
  /* eslint-enable no-control-regex */
  const openverseUrl = (value: unknown) => {
    try {
      const url = new URL(String(value ?? ''));
      return url.protocol === 'https:' && !url.username && !url.password
        ? url.toString()
        : null;
    } catch {
      return null;
    }
  };
  const openverseLicence = (code: unknown, version: unknown) => {
    const licence = openverseText(code, 32).toLowerCase();
    const suffix = openverseText(version, 12);
    if (licence === 'cc0') return `CC0${suffix ? ` ${suffix}` : ''}`;
    if (licence === 'pdm')
      return `Public Domain Mark${suffix ? ` ${suffix}` : ''}`;
    return `${licence ? `CC ${licence.toUpperCase().replaceAll('-', '–')}` : 'Open licence'}${suffix ? ` ${suffix}` : ''}`;
  };
  const normalizeDirectOpenverseImage = (
    value: OpenverseApiImage
  ): OpenverseImage | null => {
    const id = openverseText(value.id, 36);
    const landingUrl = openverseUrl(value.foreign_landing_url);
    const imageUrl = openverseUrl(value.url);
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        id
      ) ||
      !landingUrl ||
      !imageUrl
    )
      return null;
    const title = openverseText(value.title, 180) || 'Untitled image';
    const creator = openverseText(value.creator, 160) || 'Unknown creator';
    const licence = openverseLicence(value.license, value.license_version);
    const width = Number(value.width);
    const height = Number(value.height);
    return {
      id,
      title,
      creator,
      creatorUrl: openverseUrl(value.creator_url),
      licence,
      licenceUrl: openverseUrl(value.license_url),
      landingUrl,
      width: Number.isFinite(width) && width > 0 ? Math.round(width) : null,
      height: Number.isFinite(height) && height > 0 ? Math.round(height) : null,
      attribution:
        openverseText(value.attribution, 500) ||
        `“${title}” by ${creator} · ${licence}`,
      thumbnail: `https://api.openverse.org/v1/images/${id}/thumb/`,
      imageUrl
    };
  };
  const searchOpenverseDirectly = async (page: number) => {
    const requestedPage = Math.max(1, Math.min(50, Math.round(page) || 1));
    const params = new SvelteURLSearchParams({
      q: openverseQuery.trim(),
      format: 'json'
    });
    if (requestedPage > 1) params.set('page', String(requestedPage));
    let response: Response;
    try {
      response = await fetch(`https://api.openverse.org/v1/images/?${params}`, {
        headers: { accept: 'application/json' }
      });
    } catch (cause) {
      const detail =
        cause instanceof Error ? cause.message : 'browser request failed';
      throw new Error(t('openverseUnreachable', { detail }), { cause });
    }
    const data = (await response.json().catch(() => null)) as {
      result_count?: unknown;
      page_count?: unknown;
      results?: OpenverseApiImage[];
      detail?: unknown;
    } | null;
    if (!response.ok || !data)
      throw new Error(
        openverseText(data?.detail, 300) || t('openverseSearchFailed')
      );
    return {
      results: (data.results ?? [])
        .map(normalizeDirectOpenverseImage)
        .filter((image): image is OpenverseImage => Boolean(image)),
      page: requestedPage,
      pageCount: Math.max(1, Math.min(50, Number(data.page_count) || 1)),
      resultCount: Math.max(0, Number(data.result_count) || 0),
      credentialSource: 'anonymous' as const
    };
  };
  const openverseCredentials = () => ({
    clientId: openverseClientId,
    clientSecret: openverseClientSecret
  });
  const searchOpenverse = async (page = 1) => {
    if (openverseLoading) return;
    openverseLoading = true;
    openverseMessage = '';
    try {
      const anonymous =
        !openverseClientId.trim() && !openverseClientSecret.trim();
      let data;
      if (anonymous) {
        data = await searchOpenverseDirectly(page);
      } else {
        const response = await fetch('/api/admin/media/openverse/search', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            query: openverseQuery,
            page,
            ...openverseCredentials()
          })
        });
        const responseData = await response.json().catch(() => null);
        if (!response.ok || !responseData)
          throw new Error(responseData?.message ?? t('openverseSearchFailed'));
        data = responseData;
      }
      openverseResults = data.results;
      openversePage = data.page;
      openversePageCount = data.pageCount;
      openverseResultCount = data.resultCount;
      credentialSource = data.credentialSource;
      if (!data.results.length) openverseMessage = t('openverseNoResults');
    } catch (cause) {
      openverseMessage =
        cause instanceof Error ? cause.message : t('openverseSearchFailed');
    } finally {
      openverseLoading = false;
    }
  };

  const importOpenverse = async (image: OpenverseImage) => {
    if (importingId) return;
    importingId = image.id;
    openverseMessage = '';
    try {
      const response = await fetch('/api/admin/media/openverse/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: image.id, image, ...openverseCredentials() })
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.message ?? t('couldNotImportOpenverseImage'));
      assets = [
        data.asset,
        ...assets.filter((asset) => asset.id !== data.asset.id)
      ];
      message = serverText({ message: data.message, code: data.code });
      messageIsError = false;
      if (mode === 'picker') source = 'library';
      else openverseMessage = message;
      onchoose(data.asset);
    } catch (cause) {
      openverseMessage =
        cause instanceof Error
          ? cause.message
          : t('couldNotImportOpenverseImage');
    } finally {
      importingId = null;
    }
  };

  const openCrop = (asset: MediaPickerAsset) => {
    editing = { ...asset };
  };
  const mediaSaved = (asset: MediaPickerAsset) => {
    assets = assets.map((item) =>
      item.id === asset.id ? { ...item, ...asset } : item
    );
    message = t('mediaDetailsSaved');
    messageIsError = false;
    editing = null;
  };

  onMount(() => {
    if (mode === 'picker') void load();
    else loading = false;
  });
</script>

<div class={['media-picker', { compact }]} lang={format.language}>
  {#if mode === 'picker'}
    <div
      class="media-picker-sources"
      role="tablist"
      aria-label={t('mediaSource')}
    >
      <button
        type="button"
        role="tab"
        aria-selected={source === 'library'}
        class={{ active: source === 'library' }}
        onclick={() => (source = 'library')}
      >
        <Images aria-hidden="true" />{t('mediaLibrary')}
      </button>
      {#if acceptsImages}<button
          type="button"
          role="tab"
          aria-selected={source === 'openverse'}
          class={{ active: source === 'openverse' }}
          onclick={() => (source = 'openverse')}
        >
          <Search aria-hidden="true" />{t('searchOpenverse')}
        </button>{/if}
    </div>
  {/if}

  {#if source === 'library'}
    <div class="media-picker-upload">
      <label class={['button-secondary', { uploading }]}>
        <Upload aria-hidden="true" />{uploading
          ? t('uploadingMedia')
          : t('uploadMedia')}
        <input
          bind:this={fileInput}
          type="file"
          accept={fileAccept}
          onchange={upload}
          disabled={uploading}
        />
      </label>
      <span>{uploadGuidance}</span>
    </div>
    <p
      class={['form-status', messageIsError && 'form-status-error']}
      aria-live="polite"
    >
      {message}
    </p>

    <form
      class="openverse-search media-library-search"
      onsubmit={(event) => {
        event.preventDefault();
        void load();
      }}
    >
      <label for="media-library-query">{t('searchMediaLibrary')}</label>
      <div>
        <input
          id="media-library-query"
          bind:value={libraryQuery}
          type="search"
          maxlength="120"
          placeholder={t('searchFilenames')}
        />
        <button class="button-secondary" type="submit" disabled={loading}>
          <Search aria-hidden="true" />{t('search')}
        </button>
      </div>
    </form>

    {#if loading}
      <p>{t('loadingMedia')}</p>
    {:else}
      <div class="media-picker-grid">
        {#each compatibleAssets as asset (asset.id)}
          <article class={{ selected: selectedIds.includes(asset.id) }}>
            <button
              class="media-picker-choice"
              type="button"
              onclick={() => {
                // A choice made after a failed upload or load ends that error.
                if (messageIsError) {
                  message = '';
                  messageIsError = false;
                }
                onchoose(asset);
              }}
              aria-label={allowMultiple
                ? t('addAsset', { filename: asset.filename })
                : t('useAsset', { filename: asset.filename })}
            >
              {#if asset.mimeType?.startsWith('video/')}
                <video
                  src={asset.src}
                  aria-label={t('previewAsset', {
                    filename: asset.filename
                  })}
                  muted
                  playsinline
                  preload="metadata"
                  style:object-position={`${asset.focalX}% ${asset.focalY}%`}
                ></video>
              {:else if !asset.mimeType || asset.mimeType.startsWith('image/')}
                <img
                  src={asset.thumbnail ?? asset.src}
                  alt=""
                  loading="lazy"
                  style:object-position={`${asset.focalX}% ${asset.focalY}%`}
                />
              {:else}
                <span class="media-picker-file-preview">
                  <FileText aria-hidden="true" />
                </span>
              {/if}
              <span>{asset.filename}</span>
              {#if selectedIds.includes(asset.id)}<Check
                  class="selected-check"
                  aria-hidden="true"
                />{/if}
            </button>
            <button
              class="media-crop-trigger"
              type="button"
              onclick={() => openCrop(asset)}
              aria-label={t('focusAndDescribeAsset', {
                filename: asset.filename
              })}
              title={t('focusAndDescribe')}
            >
              <Crop aria-hidden="true" />
            </button>
          </article>
        {/each}
      </div>
      {#if !compatibleAssets.length}
        <p>{t('noCompatibleMedia')}</p>
      {/if}
      {#if nextCursor}
        <nav class="openverse-pagination" aria-label={t('mediaLibraryPages')}>
          <button
            class="button-secondary"
            type="button"
            disabled={loadingMore}
            onclick={() => load(true)}
          >
            {#if loadingMore}
              <LoaderCircle class="spin" aria-hidden="true" />{common(
                'loading'
              )}
            {:else}
              {t('loadOlderMedia')}
            {/if}
          </button>
        </nav>
      {/if}
    {/if}
  {:else}
    <div class="openverse-picker">
      <form
        class="openverse-search"
        onsubmit={(event) => {
          event.preventDefault();
          void searchOpenverse(1);
        }}
      >
        <label for="openverse-query">{t('searchOpenverseLabel')}</label>
        <div>
          <input
            id="openverse-query"
            bind:value={openverseQuery}
            type="search"
            minlength="2"
            maxlength="200"
            placeholder={t('openverseSearchPlaceholder')}
            required
          /><button
            class="button-primary"
            type="submit"
            disabled={openverseLoading}
          >
            {#if openverseLoading}<LoaderCircle
                class="spin"
                aria-hidden="true"
              />{:else}<Search aria-hidden="true" />{/if}{t('search')}
          </button>
        </div>
      </form>
      <details class="openverse-credentials">
        <summary>
          <KeyRound aria-hidden="true" /><span>
            <strong>{t('openverseCredentials')}</strong><small>
              {t('openverseCredentialsOptional')}
            </small>
          </span>
        </summary>
        <div class="two-column-fields">
          <div class="field">
            <label for="openverse-client-id">{t('clientId')}</label><input
              id="openverse-client-id"
              bind:value={openverseClientId}
              autocomplete="off"
              spellcheck="false"
            />
          </div>
          <div class="field">
            <label for="openverse-client-secret">
              {t('clientSecret')}
            </label><input
              id="openverse-client-secret"
              bind:value={openverseClientSecret}
              type="password"
              autocomplete="off"
              spellcheck="false"
            />
          </div>
        </div>
        <p>
          {t('openverseCredentialsHelp')}
        </p>
      </details>
      <p class="form-status" aria-live="polite">{openverseMessage}</p>

      {#if openverseResults.length}
        <div class="openverse-result-heading">
          <p>
            {t('openverseResultsSummary', {
              count: openverseResultCount,
              page: openversePage,
              total: openversePageCount
            })}
          </p>
          <span class={`openverse-auth ${credentialSource}`}>
            {credentialSource === 'anonymous'
              ? t('anonymousApi')
              : credentialSource === 'server'
                ? t('siteApiCredentials')
                : t('yourApiCredentials')}
          </span>
        </div>
        <div class="openverse-grid" aria-busy={openverseLoading}>
          {#each openverseResults as image (image.id)}
            <article>
              <img src={image.thumbnail} alt="" loading="lazy" />
              <div class="openverse-result-copy">
                <h3>{image.title}</h3>
                <p>{image.creator}</p>
                <p>
                  {image.licence}{image.width && image.height
                    ? ` · ${format.number(image.width)} × ${format.number(image.height)}`
                    : ''}
                </p>
              </div>
              <div class="openverse-result-actions">
                <a
                  href={image.landingUrl}
                  target="_blank"
                  rel="noopener noreferrer external"
                  aria-label={t('viewAtSource', { title: image.title })}
                  title={t('viewOriginalAndLicence')}
                >
                  <ExternalLink aria-hidden="true" />
                </a>
                <button
                  type="button"
                  onclick={() => importOpenverse(image)}
                  disabled={Boolean(importingId)}
                >
                  {#if importingId === image.id}<LoaderCircle
                      class="spin"
                      aria-hidden="true"
                    />{t('importing')}{:else}<Upload
                      aria-hidden="true"
                    />{mode === 'openverse-import'
                      ? t('importToLibrary')
                      : allowMultiple
                        ? t('importAndAdd')
                        : t('importAndUse')}{/if}
                </button>
              </div>
            </article>
          {/each}
        </div>
        {#if openversePageCount > 1}
          <nav
            class="openverse-pagination"
            aria-label={t('openverseResultPages')}
          >
            <button
              class="button-secondary"
              type="button"
              disabled={openverseLoading || openversePage <= 1}
              onclick={() => searchOpenverse(openversePage - 1)}
            >
              <ArrowLeft aria-hidden="true" />{t('previous')}
            </button>
            <span>
              {t('pageOf', {
                page: openversePage,
                total: openversePageCount
              })}
            </span>
            <button
              class="button-secondary"
              type="button"
              disabled={openverseLoading || openversePage >= openversePageCount}
              onclick={() => searchOpenverse(openversePage + 1)}
            >
              {t('next')}<ArrowRight aria-hidden="true" />
            </button>
          </nav>
        {/if}
      {:else if !openverseLoading && !openverseMessage}
        <div class="openverse-empty">
          <Search aria-hidden="true" /><strong>
            {t('openverseEmptyHeading')}
          </strong>
          <p>
            {t('openverseEmptyHelp')}
          </p>
        </div>
      {/if}
    </div>
  {/if}
</div>

{#if editing}<MediaEditorModal
    asset={editing}
    {sourceLocale}
    {targetLocale}
    sourceName={localeName(sourceLocale)}
    targetName={localeName(targetLocale)}
    onclose={() => (editing = null)}
    onsaved={mediaSaved}
  />{/if}
