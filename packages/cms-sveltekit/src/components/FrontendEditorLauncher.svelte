<script lang="ts">
  import { cmsPath } from '../kit-compat';
  import { page } from '$app/state';
  import { LayoutDashboard, Pencil } from '@lucide/svelte';
  import { isInterfaceLanguage } from '@carlinacms/sveltekit/i18n/interface-languages';
  import { frontendEditorLauncherText } from './frontend-editor-launcher.text';

  const {
    user,
    currentPath,
    editMode = false,
    editLabel,
    adminLabel,
    adminHref = '/admin'
  }: {
    user?: unknown;
    currentPath: string;
    editMode?: boolean;
    /** The site's own wording; by default the interface language's. */
    editLabel?: string;
    adminLabel?: string;
    adminHref?: string;
  } = $props();

  // Present only for signed-in people, the only ones who see the launcher.
  const language = $derived(page.data.interfaceLanguage);
  const entries = $derived(
    frontendEditorLauncherText[isInterfaceLanguage(language) ? language : 'en']
  );
  // The launcher's entries are plain text, never plural forms.
  const text = (key: keyof typeof entries) => String(entries[key]);
  const editHref = $derived(
    `${currentPath}${currentPath.includes('?') ? '&' : '?'}edit=1`
  );
</script>

{#if user && !editMode}
  <aside
    class="cms-frontend-editor-launcher"
    aria-label={text('websiteEditing')}
    lang={editLabel || adminLabel ? undefined : language}
  >
    <a
      class="cms-frontend-editor-launcher__edit"
      href={cmsPath(editHref as `/${string}`)}
      data-sveltekit-reload
    >
      <Pencil aria-hidden="true" />
      <span>{editLabel ?? text('editThisPage')}</span>
    </a>
    <!-- eslint-disable svelte/no-navigation-without-resolve -- Custom admin destinations may be external; internal destinations use cmsPath(). -->
    <a
      class="cms-frontend-editor-launcher__admin"
      href={adminHref.startsWith('/') && !adminHref.startsWith('//')
        ? cmsPath(adminHref as `/${string}`)
        : adminHref}
      data-sveltekit-reload
    >
      <LayoutDashboard aria-hidden="true" />
      <span>{adminLabel ?? text('openEditor')}</span>
    </a>
    <!-- eslint-enable svelte/no-navigation-without-resolve -->
  </aside>
{/if}

<style>
  .cms-frontend-editor-launcher {
    position: fixed;
    z-index: 75;
    right: 1rem;
    bottom: 1rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.45rem;
    max-width: calc(100% - 2rem);
    padding: 0.45rem;
    border: 1px solid var(--cms-color-border, #d9d4de);
    border-radius: var(--cms-shape-radius-medium, 0.75rem);
    color: var(--cms-color-text, #211f25);
    background: var(--cms-color-surface, #ffffff);
    box-shadow: 0 0.9rem 2.5rem rgb(0 0 0 / 18%);
    font-family: var(
      --cms-typography-body-font,
      ui-sans-serif,
      system-ui,
      sans-serif
    );
  }

  .cms-frontend-editor-launcher a {
    display: inline-flex;
    min-height: 42px;
    align-items: center;
    justify-content: center;
    gap: 0.45rem;
    padding: 0.55rem 0.75rem;
    border: 1px solid var(--cms-color-border, #d9d4de);
    border-radius: calc(var(--cms-shape-radius-medium, 0.75rem) * 0.7);
    color: inherit;
    background: transparent;
    font-size: 0.78rem;
    font-weight: 750;
    line-height: 1.2;
    text-decoration: none;
  }

  .cms-frontend-editor-launcher a.cms-frontend-editor-launcher__edit {
    border-color: var(--cms-color-primary, #51406b);
    color: var(--cms-color-primary-contrast, #ffffff);
    background: var(--cms-color-primary, #51406b);
  }

  .cms-frontend-editor-launcher a:hover,
  .cms-frontend-editor-launcher a:focus-visible {
    transform: translateY(-1px);
  }

  .cms-frontend-editor-launcher a:focus-visible {
    outline: 3px solid var(--cms-color-focus, #1264a3);
    outline-offset: 2px;
  }

  .cms-frontend-editor-launcher :global(svg) {
    width: 1rem;
    height: 1rem;
    flex: 0 0 1rem;
  }

  @media (max-width: 460px) {
    .cms-frontend-editor-launcher {
      right: 0.65rem;
      bottom: 0.65rem;
      left: 0.65rem;
    }

    .cms-frontend-editor-launcher a {
      flex: 1 1 auto;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .cms-frontend-editor-launcher a:hover,
    .cms-frontend-editor-launcher a:focus-visible {
      transform: none;
    }
  }
</style>
