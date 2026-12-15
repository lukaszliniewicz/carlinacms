<script lang="ts" module>
  export interface MediaChoice {
    mediaId: string | null;
    src?: string;
    alt: string;
    decorative: boolean;
    focalX: number;
    focalY: number;
    mediaKind?: 'image' | 'video' | 'audio' | 'document';
    /** Only the page hero has a layout. */
    variant?: 'split' | 'overlay';
  }
</script>

<script lang="ts">
  import type { SiteLocale } from '@carlinacms/core/content-types';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import { useInterfaceText } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import EditorDialog from '../admin/EditorDialog.svelte';
  import { editingText } from './editing.text';
  import HeroPanel from '../page-panels/HeroPanel.svelte';
  import MediaChoiceControl from '../page-panels/MediaChoice.svelte';
  import type { PanelFallbacks, PanelIssues } from '../page-panels/types';

  const {
    label,
    value,
    issues = [],
    issuesAt,
    fallbacks,
    acceptedMimeTypes,
    locale,
    sourceLocale,
    locales = [],
    onchange,
    onclose
  }: {
    label: string;
    /** What the dialog shows; a new choice also reports its source and kind. */
    value: Omit<MediaChoice, 'mediaKind'>;
    issues?: readonly string[];
    /** The page hero's messages by field, which its panel shows in place. */
    issuesAt?: PanelIssues;
    fallbacks?: PanelFallbacks;
    acceptedMimeTypes?: readonly string[];
    locale: string;
    sourceLocale: string;
    locales?: readonly SiteLocale[];
    onchange: (change: Partial<MediaChoice>) => void;
    onclose: () => void;
  } = $props();

  const t = useInterfaceText(editingText);
  const common = useInterfaceText(commonText);
  const media = $derived({
    locale,
    sourceLocale,
    locales,
    picker: 'inline' as const
  });
  // Removing closes the dialog: there is nothing left to describe.
  const remove = () => {
    onchange({ mediaId: null, src: undefined });
    onclose();
  };
</script>

<EditorDialog
  title={label}
  description={t('mediaDescription')}
  closeLabel={common('close')}
  size="wide"
  {onclose}
>
  <div class="cms-edit-media-dialog">
    {#if value.variant}
      <HeroPanel
        value={{ ...value, variant: value.variant }}
        issues={issuesAt ?? (() => issues)}
        {fallbacks}
        {media}
        {onchange}
        onremove={remove}
      />
    {:else}
      <MediaChoiceControl
        text={{
          empty: t('mediaEmpty', { label }),
          choose: t('chooseMedia', { label }),
          replace: t('replaceMedia', { label }),
          remove: t('removeMedia', { label })
        }}
        {value}
        decorative
        focus
        mediaIssues={value.mediaId ? [] : issues}
        altIssues={value.mediaId ? issues : []}
        {acceptedMimeTypes}
        {media}
        {onchange}
        onremove={remove}
      />
    {/if}
  </div>
</EditorDialog>
