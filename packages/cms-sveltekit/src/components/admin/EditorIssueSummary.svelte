<!--
  Edit-only, so its styles travel with its script: a site that loads its edit
  view on demand would otherwise link this stylesheet on every public page,
  because SvelteKit links the CSS of a page's dynamic imports eagerly.
-->
<svelte:options css="injected" />

<script lang="ts">
  import { cmsPath } from '../../kit-compat';
  import { CircleAlert } from '@lucide/svelte';
  import {
    withFieldLabel,
    type EditorIssue,
    type EditorIssueSide
  } from '@carlinacms/sveltekit/editor/editor-issues';
  import {
    useDefaultLabel,
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { editorIssueSummaryText } from './editor-issue-summary.text';

  const t = useInterfaceText(editorIssueSummaryText);
  const serverText = useServerText();
  const defaultLabel = useDefaultLabel();
  const format = useInterfaceFormat();
  const issueText = (issue: EditorIssue) =>
    serverText(withFieldLabel(issue, defaultLabel));

  const {
    heading,
    issues,
    warnings = [],
    codedWarnings,
    sideLabels,
    onfocus,
    canFocus = () => true,
    elsewhere
  }: {
    heading: string;
    issues: readonly EditorIssue[];
    /** Suggestions that did not block, listed after the blockers. */
    warnings?: readonly string[];
    /** The same suggestions with codes, shown translated when present. */
    codedWarnings?: readonly EditorIssue[];
    /** Names for the two pages when the issues come from a page pair. */
    sideLabels?: Readonly<Record<EditorIssueSide, string>>;
    /** Moves focus to the field an issue names. */
    onfocus?: (target: string) => void;
    /** Whether the field an issue names is on this screen. */
    canFocus?: (target: string) => boolean;
    /** Where to fix an issue whose field is not on this screen. */
    elsewhere?: { href: string; label: string };
  } = $props();

  const headingId = $props.id();
  // Internal destinations keep the app's base path; others are used as given.
  const elsewhereHref = $derived(
    elsewhere?.href.startsWith('/') && !elsewhere.href.startsWith('//')
      ? cmsPath(elsewhere.href as `/${string}`)
      : elsewhere?.href
  );
</script>

<section
  class="editor-issues"
  lang={format.language}
  role="alert"
  aria-labelledby={headingId}
>
  <CircleAlert aria-hidden="true" />
  <div class="editor-issues-body">
    <h2 id={headingId}>{heading}</h2>
    <ul>
      {#each issues as issue, index (index)}
        <li>
          {#if issue.side && sideLabels}
            <span class="editor-issue-side">{sideLabels[issue.side]}:</span>
          {/if}
          {#if issue.target && onfocus && canFocus(issue.target)}
            <button
              type="button"
              class="editor-issue-link"
              onclick={() => onfocus(issue.target!)}
            >
              {issueText(issue)}
            </button>
          {:else}
            <span>{issueText(issue)}</span>
            {#if issue.target && elsewhere}
              <!-- eslint-disable svelte/no-navigation-without-resolve -- Internal destinations use cmsPath(); external destinations are kept. -->
              <a href={elsewhereHref} data-sveltekit-reload>
                {elsewhere.label}
              </a>
              <!-- eslint-enable svelte/no-navigation-without-resolve -->
            {/if}
          {/if}
        </li>
      {/each}
    </ul>
    {#if codedWarnings?.length}
      <h3>{t('suggestions')}</h3>
      <ul class="editor-issue-warnings">
        {#each codedWarnings as warning, index (index)}<li>
            {issueText(warning)}
          </li>{/each}
      </ul>
    {:else if warnings.length}
      <h3>{t('suggestions')}</h3>
      <ul class="editor-issue-warnings">
        {#each warnings as warning, index (index)}<li>{warning}</li>{/each}
      </ul>
    {/if}
  </div>
</section>

<style>
  .editor-issues {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0.5rem 0.75rem;
    margin: 1rem 0;
    padding: 1rem;
    border-left: 5px solid var(--cms-admin-danger);
    border-radius: var(--cms-admin-radius);
    background: var(--cms-admin-danger-surface);
    color: var(--cms-admin-ink);
  }

  .editor-issues > :global(svg) {
    width: 1.25rem;
    height: 1.25rem;
    margin-top: 0.1rem;
    color: var(--cms-admin-danger);
  }

  .editor-issues h2 {
    margin: 0;
    font-size: 1rem;
  }

  .editor-issues h3 {
    margin: 0.75rem 0 0;
    font-size: 0.85rem;
  }

  .editor-issues ul {
    display: grid;
    gap: 0.35rem;
    margin: 0.5rem 0 0;
    padding-left: 1.1rem;
  }

  .editor-issue-side {
    font-weight: 700;
  }

  .editor-issue-link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--cms-admin-link);
    font: inherit;
    text-align: start;
    text-decoration: underline;
    text-underline-offset: 0.15em;
    cursor: pointer;
  }

  .editor-issue-link:hover {
    text-decoration-thickness: 2px;
  }

  .editor-issue-link:focus-visible,
  .editor-issues a:focus-visible {
    outline: 3px solid var(--cms-admin-focus);
    outline-offset: 2px;
  }

  .editor-issue-warnings {
    color: var(--cms-admin-muted);
  }
</style>
