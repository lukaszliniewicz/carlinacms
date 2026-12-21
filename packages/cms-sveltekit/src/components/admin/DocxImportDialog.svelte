<script lang="ts">
  import { SvelteMap } from 'svelte/reactivity';
  import {
    AlertTriangle,
    FileText,
    FileUp,
    Image as ImageIcon,
    LoaderCircle,
    Table2
  } from '@lucide/svelte';
  import {
    convertDocx,
    inspectDocxHtml,
    normalizeDocxHtml,
    type DocxConversion,
    type ImportedMediaAsset
  } from '@carlinacms/sveltekit/editor/docx-import';
  import { editorText } from '@carlinacms/sveltekit/editor/editor.text';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import { useInterfaceText } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import EditorDialog from './EditorDialog.svelte';
  import { docxImportText } from './docx-import.text';

  const t = useInterfaceText(docxImportText);
  const tc = useInterfaceText(commonText);
  const te = useInterfaceText(editorText);

  const {
    onclose,
    onimport
  }: {
    onclose: () => void;
    onimport: (result: {
      html: string;
      blockCount: number;
      warnings: string[];
    }) => void;
  } = $props();

  let fileInput = $state<HTMLInputElement>();
  let filename = $state('');
  let conversion = $state.raw<DocxConversion | null>(null);
  let preview = $state<ReturnType<typeof inspectDocxHtml> | null>(null);
  let converting = $state(false);
  let importing = $state(false);
  let message = $state('');

  const supportedImages = new SvelteMap([
    ['image/jpeg', 'jpg'],
    ['image/png', 'png'],
    ['image/webp', 'webp'],
    ['image/avif', 'avif']
  ]);

  const chooseFile = async () => {
    const file = fileInput?.files?.[0];
    conversion = null;
    preview = null;
    message = '';
    if (!file) return;
    filename = file.name;
    if (!file.name.toLowerCase().endsWith('.docx')) {
      message = t('chooseDocxError');
      return;
    }
    converting = true;
    try {
      conversion = await convertDocx(await file.arrayBuffer());
      preview = inspectDocxHtml(conversion.html);
    } catch (cause) {
      message =
        cause instanceof Error ? cause.message : te('docxCouldNotConvert');
    } finally {
      converting = false;
    }
  };

  const uploadImage = async (
    image: DocxConversion['images'][number],
    index: number
  ) => {
    const extension = supportedImages.get(image.contentType);
    if (!extension) return null;
    const body = new FormData();
    body.set(
      'file',
      new File([image.data], `word-image-${index + 1}.${extension}`, {
        type: image.contentType
      })
    );
    const response = await fetch('/api/admin/media', { method: 'POST', body });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.asset)
      throw new Error(
        data?.message ?? t('imageUploadFailed', { number: index + 1 })
      );
    return data.asset as ImportedMediaAsset;
  };

  const importDocument = async () => {
    if (!conversion || importing) return;
    importing = true;
    message = '';
    const warnings = [...conversion.messages];
    const assets = new SvelteMap<string, ImportedMediaAsset>();
    for (const [index, image] of conversion.images.entries()) {
      if (!supportedImages.has(image.contentType)) {
        warnings.push(
          t('unsupportedImageFormat', {
            number: index + 1,
            format: image.contentType
          })
        );
        continue;
      }
      try {
        const asset = await uploadImage(image, index);
        if (asset) assets.set(`docx-import:${image.id}`, asset);
      } catch (cause) {
        warnings.push(
          cause instanceof Error
            ? cause.message
            : t('imageUploadOmitted', { number: index + 1 })
        );
      }
    }
    try {
      const normalized = normalizeDocxHtml(conversion.html, assets);
      if (!normalized.blockCount) throw new Error(t('noSupportedContent'));
      if (conversion.images.length) warnings.push(t('imagesNeedAltText'));
      onimport({ ...normalized, warnings: [...new Set(warnings)] });
    } catch (cause) {
      message = cause instanceof Error ? cause.message : t('insertFailed');
      importing = false;
    }
  };
</script>

<EditorDialog
  eyebrow={t('eyebrow')}
  title={t('title')}
  description={t('description')}
  closeLabel={t('closeLabel')}
  closeDisabled={importing}
  size="medium"
  {onclose}
>
  <div class="docx-import-dialog">
    <label class={['docx-file-picker', { busy: converting || importing }]}>
      {#if converting}<LoaderCircle
          class="spin"
          aria-hidden="true"
        />{:else}<FileUp aria-hidden="true" />{/if}
      <span>
        <strong>{filename || t('chooseFileLabel')}</strong><small>
          {t('fileHint')}
        </small>
      </span>
      <input
        bind:this={fileInput}
        type="file"
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onchange={chooseFile}
        disabled={converting || importing}
      />
    </label>

    {#if message}<p class="form-status docx-import-error" role="alert">
        {message}
      </p>{/if}
    {#if preview && conversion}
      <section
        class="docx-import-preview"
        aria-labelledby="docx-preview-heading"
      >
        <h3 id="docx-preview-heading">{t('structuralPreview')}</h3>
        <div class="docx-import-stats">
          <span>
            <FileText aria-hidden="true" />{t('statsBlocks', {
              count: preview.approximateBlocks
            })}
          </span>
          <span>
            <Table2 aria-hidden="true" />{t('statsTables', {
              count: preview.tables
            })}
          </span>
          <span>
            <ImageIcon aria-hidden="true" />{t('statsImages', {
              count: preview.images
            })}
          </span>
        </div>
        {#if preview.excerpt}<p class="docx-import-excerpt">
            {preview.excerpt}{preview.excerpt.length === 360 ? '…' : ''}
          </p>{/if}
        {#if conversion.messages.length}
          <div class="docx-import-warnings">
            <AlertTriangle aria-hidden="true" />
            <div>
              <strong>
                {t('mammothNotes', {
                  count: conversion.messages.length
                })}
              </strong>
              <ul>
                {#each conversion.messages as warning, index (index)}<li>
                    {warning}
                  </li>{/each}
              </ul>
            </div>
          </div>
        {/if}
      </section>
      <div class="docx-import-actions">
        <button
          class="button-secondary"
          type="button"
          onclick={onclose}
          disabled={importing}
        >
          {tc('cancel')}
        </button>
        <button
          class="button-primary"
          type="button"
          onclick={importDocument}
          disabled={importing}
        >
          {#if importing}<LoaderCircle class="spin" aria-hidden="true" />{t(
              'importing'
            )}{:else}<FileUp aria-hidden="true" />{t('importBlocks', {
              count: preview.approximateBlocks
            })}{/if}
        </button>
      </div>
    {/if}
  </div>
</EditorDialog>
