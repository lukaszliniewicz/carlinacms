<script lang="ts" module>
  /** Toolbars on the page, in mounting order. */
  let shownToolbars: HTMLElement[] = [];

  const measureToolbarSpace = (node: HTMLElement) => {
    const top = node.getBoundingClientRect().top;
    const space = Math.max(0, Math.ceil(window.innerHeight - top));
    document.documentElement.style.setProperty(
      '--cms-editor-toolbar-space',
      `${space}px`
    );
  };
</script>

<script lang="ts">
  import { resolve } from '$app/paths';
  import {
    Check,
    Cloud,
    Columns2,
    ExternalLink,
    Eye,
    History,
    Languages,
    PencilLine,
    Plus,
    RotateCw,
    Save,
    Send,
    TriangleAlert,
    X
  } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
  import type { Action } from 'svelte/action';
  import type { LocaleCode } from '@carlinacms/core/content-types';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { editorChromeText } from './editor-chrome.text';

  const t = useInterfaceText(editorChromeText);
  const tc = useInterfaceText(commonText);
  const format = useInterfaceFormat();

  const {
    locale,
    status,
    pending = null,
    message,
    exitHref,
    fullEditorHref,
    alternateHref,
    translationHref,
    translationMode = false,
    pairEditing = false,
    paletteOpen = false,
    isAdmin,
    canPublish,
    onadd,
    actionsDisabled,
    onsave,
    onpublish,
    onretry,
    notice,
    extra,
    previewing = false,
    onpreview,
    onhistory
  }: {
    locale: LocaleCode;
    status: 'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict';
    /** The request in flight, named in the status. */
    pending?: 'save' | 'publish' | 'unpublish' | null;
    message?: string;
    exitHref: string;
    fullEditorHref: string;
    alternateHref?: string;
    translationHref?: string;
    translationMode?: boolean;
    pairEditing?: boolean;
    paletteOpen?: boolean;
    isAdmin: boolean;
    /** Publishers and administrators. Defaults to `isAdmin`. */
    canPublish?: boolean;
    onadd?: () => void;
    /** Default: blocked while saving or in conflict. */
    actionsDisabled?: boolean;
    onsave: () => void;
    onpublish: () => void;
    /** Offered as "Try again" after a request failed. */
    onretry?: () => void;
    /** A blocking message, such as a save conflict, shown above the controls. */
    notice?: Snippet;
    /** Further controls, shown before the link to the full editor. */
    extra?: Snippet;
    /** The draft is shown as visitors will see it. */
    previewing?: boolean;
    /** Switches between editing and the preview. */
    onpreview?: () => void;
    /** Opens the page's published versions. */
    onhistory?: () => void;
  } = $props();
  const saveBlocked = $derived(
    actionsDisabled ?? (status === 'saving' || status === 'conflict')
  );

  // Publishes the space the toolbar takes at the foot of the viewport as
  // `--cms-editor-toolbar-space`, so focus scrolling clears it and a
  // full-height section can leave room for it.
  const publishSpace: Action<HTMLElement> = (node) => {
    const update = () => measureToolbarSpace(node);
    const observer =
      typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    observer?.observe(node);
    window.addEventListener('resize', update);
    shownToolbars.push(node);
    update();
    return {
      destroy() {
        observer?.disconnect();
        window.removeEventListener('resize', update);
        shownToolbars = shownToolbars.filter(
          (toolbar) => toolbar !== node && toolbar.isConnected
        );
        // Another toolbar, mounted before this one left, keeps its space.
        const remaining = shownToolbars.at(-1);
        if (remaining) measureToolbarSpace(remaining);
        else
          document.documentElement.style.removeProperty(
            '--cms-editor-toolbar-space'
          );
      }
    };
  };
</script>

<aside
  class="inline-editor-toolbar"
  lang={format.language}
  aria-label={t('controlsLabel')}
  use:publishSpace
>
  {#if notice}<div class="inline-editor-notice">{@render notice()}</div>{/if}
  <div class="inline-editor-state">
    <strong>
      {previewing
        ? t('previewingLanguage', {
            language: format.languageName(locale)
          })
        : translationMode
          ? t('reviewingTranslationLanguage', {
              language: format.languageName(locale)
            })
          : t('editingLanguage', {
              language: format.languageName(locale)
            })}
    </strong>
    <span aria-live="polite">
      {#if pending === 'publish'}<Cloud aria-hidden="true" />{t('publishing')}
      {:else if pending === 'unpublish'}<Cloud aria-hidden="true" />{t(
          'unpublishing'
        )}
      {:else if status === 'saving'}<Cloud aria-hidden="true" />{tc('saving')}
      {:else if status === 'saved'}<Check aria-hidden="true" />{message ||
          t('draftSaved')}
      {:else if status === 'dirty'}{tc('unsavedChanges')}
      {:else if status === 'conflict'}<TriangleAlert aria-hidden="true" />{t(
          'conflictStatus'
        )}
      {:else if status === 'error'}<TriangleAlert
          aria-hidden="true"
        />{message || t('couldNotSave')}
      {:else if previewing}{t('previewingDraft')}
      {:else}{t('editingDraft')}{/if}
    </span>
    {#if status === 'error' && onretry}<button
        class="inline-editor-retry"
        type="button"
        onclick={onretry}
      >
        <RotateCw aria-hidden="true" />{tc('retry')}
      </button>{:else if onhistory && !previewing}<button
        class="inline-editor-history"
        type="button"
        aria-haspopup="dialog"
        onclick={onhistory}
      >
        <History aria-hidden="true" />{t('history')}
      </button>{/if}
  </div>
  <div class="inline-editor-actions">
    {#if !previewing}
      {#if alternateHref}<a
          href={resolve(`${alternateHref}?edit=1` as `/${string}`)}
          data-sveltekit-reload
        >
          <Languages aria-hidden="true" />{format.languageName(
            alternateHref.split('/')[1] ?? '',
            'standalone'
          )}
        </a>{/if}
      {#if translationHref}<a
          class:translation-view-active={translationMode}
          href={resolve(
            (translationMode
              ? `${exitHref}?edit=1#main-content`
              : translationHref) as `/${string}`
          )}
          data-sveltekit-reload
        >
          <Columns2 aria-hidden="true" />{translationMode
            ? t('pageEditing')
            : t('translateReview')}
        </a>{/if}
      {#if onadd}<button
          class="inline-add-element"
          type="button"
          aria-expanded={paletteOpen}
          onclick={onadd}
        >
          <Plus aria-hidden="true" />{t('addBlock')}
        </button>{/if}
      {@render extra?.()}
    {/if}
    <!-- One button in both states, so focus stays on it. -->
    {#if onpreview}<button
        class="inline-preview-toggle"
        type="button"
        onclick={onpreview}
      >
        {#if previewing}<PencilLine aria-hidden="true" />{t(
            'backToEditing'
          )}{:else}<Eye aria-hidden="true" />{t('preview')}{/if}
      </button>{/if}
    {#if !previewing}
      <!-- eslint-disable svelte/no-navigation-without-resolve -- Custom editor destinations may be external; internal destinations use resolve(). -->
      <a
        href={fullEditorHref.startsWith('/') && !fullEditorHref.startsWith('//')
          ? resolve(fullEditorHref as `/${string}`)
          : fullEditorHref}
        data-sveltekit-reload
      >
        <ExternalLink aria-hidden="true" />{t('fullEditor')}
      </a>
      <!-- eslint-enable svelte/no-navigation-without-resolve -->
      <button type="button" onclick={onsave} disabled={saveBlocked}>
        <Save aria-hidden="true" />{pairEditing
          ? t('saveBothDrafts')
          : t('saveDraft')}
      </button>
    {/if}
    {#if canPublish ?? isAdmin}<button
        class="inline-publish"
        type="button"
        onclick={onpublish}
        disabled={saveBlocked}
      >
        <Send aria-hidden="true" />{pairEditing
          ? t('publishBoth')
          : t('publish')}
      </button>{/if}
    <a
      class="inline-editor-exit"
      href={resolve(`${exitHref}?edit=0` as `/${string}`)}
      data-sveltekit-reload
    >
      <X aria-hidden="true" /><span class="visually-hidden">
        {t('exitEditing')}
      </span>
    </a>
  </div>
</aside>
