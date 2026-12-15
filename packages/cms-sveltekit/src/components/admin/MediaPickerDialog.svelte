<script lang="ts">
  import type { SiteLocale } from '@carlinacms/core/content-types';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import { useInterfaceText } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import EditorDialog from './EditorDialog.svelte';
  import MediaPicker, { type MediaPickerAsset } from './MediaPicker.svelte';
  import { mediaPickerText } from './media-picker.text';

  const t = useInterfaceText(mediaPickerText);
  const common = useInterfaceText(commonText);

  const defaultAcceptedMimeTypes = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/avif'
  ] as const;

  const {
    title,
    description,
    selectedIds = [],
    allowMultiple = false,
    sourceLocale = 'en',
    targetLocale = sourceLocale,
    locales = [],
    acceptedMimeTypes = defaultAcceptedMimeTypes,
    onchoose,
    onclose
  }: {
    title?: string;
    description?: string;
    selectedIds?: string[];
    allowMultiple?: boolean;
    sourceLocale?: string;
    targetLocale?: string;
    locales?: SiteLocale[];
    acceptedMimeTypes?: readonly string[];
    onchoose: (asset: MediaPickerAsset) => void;
    onclose: () => void;
  } = $props();

  const shownTitle = $derived(title ?? t('chooseMediaTitle'));
  const shownDescription = $derived(description ?? t('chooseMediaDescription'));

  const choose = (asset: MediaPickerAsset) => {
    onchoose(asset);
    if (!allowMultiple) onclose();
  };
</script>

{#snippet footer()}
  <button class="button-secondary" type="button" onclick={onclose}>
    {allowMultiple ? common('done') : common('cancel')}
  </button>
{/snippet}

<EditorDialog
  eyebrow={t('mediaLibrary')}
  title={shownTitle}
  description={shownDescription}
  closeLabel={t('closeMediaChooser')}
  size="wide"
  {onclose}
  {footer}
>
  <MediaPicker
    onchoose={choose}
    {selectedIds}
    {allowMultiple}
    {sourceLocale}
    {targetLocale}
    {locales}
    {acceptedMimeTypes}
  />
</EditorDialog>
