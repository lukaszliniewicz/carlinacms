<!--
  Edit-only, so its styles travel with its script: a site that loads its edit
  view on demand would otherwise link this stylesheet on every public page,
  because SvelteKit links the CSS of a page's dynamic imports eagerly.
-->
<svelte:options css="injected" />

<script lang="ts">
  import { TriangleAlert } from '@lucide/svelte';
  import type { DraftSession } from '@carlinacms/sveltekit/editor/draft-session.svelte';
  import type {
    EditorIssue,
    EditorIssueSide
  } from '@carlinacms/sveltekit/editor/editor-issues';
  import {
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { removedMarkupText } from './removed-markup.text';

  /**
   * The layout a save would take out, with the way to save anyway, and the
   * layout earlier saves took out.
   */
  const {
    session,
    sideLabels
  }: {
    session: Pick<
      DraftSession,
      | 'removedMarkup'
      | 'markupRefusal'
      | 'busy'
      | 'dismissRemovedMarkup'
      | 'acceptMarkupRemoval'
    >;
    /** Names for the two pages when the save covers a page pair. */
    sideLabels?: Readonly<Record<EditorIssueSide, string>>;
  } = $props();

  const t = useInterfaceText(removedMarkupText);
  const serverText = useServerText();
  const format = useInterfaceFormat();
  const id = $props.id();
</script>

{#snippet blocks(issues: readonly EditorIssue[])}
  <ul>
    {#each issues as issue, index (index)}
      <li>
        {#if issue.side && sideLabels}<strong>
            {sideLabels[issue.side]}:
          </strong>{/if}
        {serverText(issue)}
      </li>
    {/each}
  </ul>
{/snippet}

{#if session.markupRefusal}
  <section
    class="removed-markup removed-markup-refused"
    lang={format.language}
    role="alert"
    aria-labelledby={`${id}-refused`}
  >
    <TriangleAlert aria-hidden="true" />
    <div>
      <h2 id={`${id}-refused`}>{t('refusedHeading')}</h2>
      <p>{t('refusedHelp')}</p>
      {@render blocks(session.markupRefusal.issues)}
      <!-- A submit button, so it also works before the editor starts. -->
      <button
        type="submit"
        name="acknowledgeRemovedMarkup"
        value="true"
        disabled={session.busy}
        onclick={(event) => {
          event.preventDefault();
          session.acceptMarkupRemoval();
        }}
      >
        {session.markupRefusal.request === 'publish'
          ? t('publishAnyway')
          : t('saveAnyway')}
      </button>
    </div>
  </section>
{/if}
{#if session.removedMarkup.length}
  <section
    class="removed-markup"
    lang={format.language}
    role="status"
    aria-labelledby={`${id}-removed`}
  >
    <TriangleAlert aria-hidden="true" />
    <div>
      <h2 id={`${id}-removed`}>{t('removedHeading')}</h2>
      <p>{t('removedHelp')}</p>
      {@render blocks(session.removedMarkup)}
      <button type="button" onclick={() => session.dismissRemovedMarkup()}>
        {t('dismiss')}
      </button>
    </div>
  </section>
{/if}

<style>
  .removed-markup {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0.5rem 0.75rem;
    margin: 1rem 0;
    padding: 1rem;
    border: 1px solid var(--cms-admin-line);
    border-radius: var(--cms-admin-radius);
    background: var(--cms-admin-panel);
    color: var(--cms-admin-ink);
  }

  .removed-markup-refused {
    border-color: var(--cms-admin-danger);
    background: var(--cms-admin-danger-surface);
  }

  .removed-markup > :global(svg) {
    width: 1.25rem;
    height: 1.25rem;
    margin-top: 0.15rem;
    color: var(--cms-admin-danger);
  }

  .removed-markup h2 {
    margin: 0;
    font-size: 1rem;
  }

  .removed-markup p {
    margin: 0.25rem 0 0;
  }

  .removed-markup ul {
    display: grid;
    gap: 0.35rem;
    max-height: 14rem;
    margin: 0.5rem 0 0;
    padding-left: 1.1rem;
    overflow: auto;
    overflow-wrap: anywhere;
  }

  .removed-markup button {
    min-height: 2.5rem;
    margin-top: 0.75rem;
    padding: 0.5rem 0.9rem;
    border: var(--cms-admin-border-width) solid var(--cms-admin-primary);
    border-radius: var(--cms-admin-radius-small);
    background: var(--cms-admin-panel);
    color: var(--cms-admin-primary);
    font: inherit;
    font-weight: 650;
    cursor: pointer;
  }

  .removed-markup button:focus-visible {
    outline: 3px solid var(--cms-admin-focus);
    outline-offset: 2px;
  }

  .removed-markup button:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }
</style>
