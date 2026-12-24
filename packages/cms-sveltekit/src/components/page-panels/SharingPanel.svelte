<script lang="ts">
  import { pageTextField } from '@carlinacms/core/page-fields';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import MediaChoice from './MediaChoice.svelte';
  import PanelTextField from './PanelTextField.svelte';
  import { pagePanelsText } from './page-panels.text';
  import type {
    PanelFallbacks,
    PanelIssues,
    PanelMediaOptions,
    SharingPanelValue
  } from './types';

  const {
    value,
    issues = () => [],
    fallbacks = {},
    heroSrc,
    media,
    readonly = false,
    onchange,
    onremove
  }: {
    value: SharingPanelValue;
    issues?: PanelIssues;
    /** The page's own values, used when a field is empty. */
    fallbacks?: PanelFallbacks;
    /** The hero image, which is shared when the page has no image of its own. */
    heroSrc?: string;
    media: PanelMediaOptions;
    readonly?: boolean;
    onchange: (change: Partial<SharingPanelValue>) => void;
    /** Removes the image; by default the choice is simply cleared. */
    onremove?: () => void;
  } = $props();

  const t = useInterfaceText(pagePanelsText);
  const format = useInterfaceFormat();
  const uid = $props.id();
  const title = pageTextField('socialTitle');
  const description = pageTextField('socialDescription');
  const alt = pageTextField('socialImageAlt');
  const imageHelp = $derived(
    value.socialMediaId
      ? undefined
      : heroSrc
        ? t('sharesHeroImage')
        : t('sharesDefaultImage')
  );
</script>

<div class="page-panel" lang={format.language}>
  <PanelTextField
    field={title}
    value={value.socialTitle}
    issues={issues('socialTitle')}
    {fallbacks}
    {readonly}
    onchange={(socialTitle) => onchange({ socialTitle })}
  />
  <PanelTextField
    field={description}
    value={value.socialDescription}
    issues={issues('socialDescription')}
    {fallbacks}
    {readonly}
    onchange={(socialDescription) => onchange({ socialDescription })}
  />
  <div
    class="sharing-panel-image"
    role="group"
    aria-labelledby={`${uid}-image`}
  >
    <span class="sharing-panel-label" id={`${uid}-image`}>
      {t('sharedImage')}
    </span>
    {#if imageHelp}<p class="sharing-panel-help">{imageHelp}</p>{/if}
    <MediaChoice
      text={{
        empty: t('sharedImageEmpty'),
        choose: t('chooseSharedImage'),
        replace: t('replaceSharedImage'),
        remove: t('removeSharedImage')
      }}
      value={{
        mediaId: value.socialMediaId,
        src: value.socialSrc,
        alt: value.socialImageAlt
      }}
      names={{ mediaId: 'socialMediaId', alt: 'socialImageAlt' }}
      altLabel={t('sharedImageDescription')}
      altHelp={t('imageDescriptionHelp')}
      altMaxLength={alt.maxLength}
      altPlaceholder={alt.fallback
        ?.map((name) => fallbacks[name])
        .find((text) => text?.trim())}
      mediaIssues={issues('socialMediaId')}
      altIssues={issues('socialImageAlt')}
      acceptedMimeTypes={[
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/avif'
      ]}
      {media}
      {readonly}
      onchange={(change) =>
        onchange({
          ...(change.mediaId !== undefined
            ? { socialMediaId: change.mediaId }
            : {}),
          ...('src' in change ? { socialSrc: change.src } : {}),
          ...(change.alt !== undefined ? { socialImageAlt: change.alt } : {})
        })}
      {onremove}
    />
  </div>
</div>

<style>
  .page-panel {
    display: grid;
    gap: 1.1rem;
    min-width: 0;
  }

  .sharing-panel-image {
    display: grid;
    gap: 0.45rem;
  }

  .sharing-panel-label {
    font-size: 0.82rem;
    font-weight: 600;
  }

  .sharing-panel-help {
    margin: 0;
    color: var(--cms-admin-muted);
    font-size: 0.8125rem;
  }
</style>
