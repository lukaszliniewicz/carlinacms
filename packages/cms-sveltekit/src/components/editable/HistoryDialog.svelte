<script lang="ts">
  import { ArrowLeft, Eye, RotateCcw, Undo2 } from '@lucide/svelte';
  import { onMount, tick } from 'svelte';
  import type { PageContent } from '@carlinacms/core/content-types';
  import type { EditableSurfaceDefinition } from '@carlinacms/core/editable-surfaces';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import { serverTextParts } from '@carlinacms/sveltekit/i18n/server-text';
  import {
    useDefaultLabel,
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import EditorDialog from '../admin/EditorDialog.svelte';
  import RevisionPreview from '../admin/RevisionPreview.svelte';
  import { historyText } from './history.text';

  /**
   * The page's published versions: preview one, restore one into the draft
   * (administrators), or put the draft back to the published page. Both
   * replace the draft, so both ask first.
   */
  const t = useInterfaceText(historyText);
  const common = useInterfaceText(commonText);
  const serverText = useServerText();
  const defaultLabel = useDefaultLabel();
  const changeLabel = (change: { key: string; label: string }) =>
    defaultLabel(`revision.${change.key}`, change.label);
  const format = useInterfaceFormat();

  const {
    pageId,
    isAdmin,
    published,
    draftDiffers,
    unsaved,
    busy,
    lockVersion,
    surfaces = [],
    hold,
    ondone,
    onclose
  }: {
    pageId: string;
    isAdmin: boolean;
    /** The page has a published version to go back to. */
    published: boolean;
    /** The draft differs from the published page. */
    draftDiffers: boolean;
    /** Changes not saved yet, which a revert or restore also discards. */
    unsaved: boolean;
    /** A save is in flight; the draft cannot be replaced meanwhile. */
    busy: boolean;
    lockVersion: number;
    surfaces?: readonly EditableSurfaceDefinition[];
    /**
     * Holds the draft's autosave while the server replaces the draft; the
     * returned function lets it go again.
     */
    hold?: () => () => void;
    /** The draft was replaced; the page should load it. */
    ondone: (message: string) => void;
    onclose: () => void;
  } = $props();

  interface Revision {
    id: string;
    revisionNumber: number;
    createdAt: string;
    createdByName?: string | null;
    changes: { key: string; label: string }[];
  }

  type View =
    | { kind: 'list' }
    | { kind: 'preview'; revision: Revision }
    | { kind: 'revert' }
    | { kind: 'restore'; revision: Revision };

  let view = $state<View>({ kind: 'list' });
  let revisions = $state<Revision[]>([]);
  let loading = $state(true);
  let loadProblem = $state('');
  let snapshot = $state<PageContent | null>(null);
  let snapshotProblem = $state('');
  let sending = $state(false);
  let sendProblem = $state('');
  let focusTarget = $state<HTMLElement>();
  /** Where focus goes back to on returning to the list. */
  let returnTo: string | null = null;

  const base = $derived(`/api/admin/pages/${encodeURIComponent(pageId)}`);
  const when = (value: string) => format.date(value);
  const author = (revision: Revision) =>
    revision.createdByName || t('formerUser');

  /** Reads JSON, or says plainly why there is none. */
  const readJson = async (response: Response) => {
    if (!response.headers.get('content-type')?.includes('json'))
      throw new Error(t('sessionEnded'));
    const data = await response.json();
    if (!response.ok || data?.success === false)
      throw new Error(data?.message || t('requestFailed'));
    return data;
  };

  onMount(() => {
    const controller = new AbortController();
    fetch(`${base}/revisions`, { signal: controller.signal })
      .then(readJson)
      .then((data) => {
        revisions = (data.revisions ?? []).map((item: Revision) => ({
          ...item,
          id: String(item.id),
          changes: item.changes ?? []
        }));
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        loadProblem =
          cause instanceof Error ? cause.message : t('versionsLoadFailed');
      })
      .finally(() => (loading = false));
    return () => controller.abort();
  });

  const show = async (next: View, from?: string) => {
    if (from) returnTo = from;
    view = next;
    sendProblem = '';
    await tick();
    if (next.kind === 'list' && returnTo)
      document.getElementById(returnTo)?.focus();
    else focusTarget?.focus();
  };

  const preview = (revision: Revision) => {
    snapshot = null;
    snapshotProblem = '';
    void show({ kind: 'preview', revision }, `history-preview-${revision.id}`);
    fetch(`${base}/revisions/${encodeURIComponent(revision.id)}`)
      .then(readJson)
      .then((data) => {
        if (view.kind === 'preview' && view.revision.id === revision.id)
          snapshot = data.revision?.snapshot ?? null;
      })
      .catch((cause: unknown) => {
        if (view.kind !== 'preview' || view.revision.id !== revision.id) return;
        snapshotProblem =
          cause instanceof Error ? cause.message : t('versionLoadFailed');
      });
  };

  const send = async (url: string) => {
    sending = true;
    sendProblem = '';
    const release = hold?.();
    try {
      const data = await readJson(
        await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ lockVersion })
        })
      );
      ondone(
        typeof data.message === 'string'
          ? serverText({ message: data.message, ...serverTextParts(data) })
          : t('draftReplaced')
      );
    } catch (cause) {
      release?.();
      sendProblem =
        cause instanceof Error ? cause.message : t('draftNotReplaced');
      sending = false;
      // The pressed button was disabled while sending, which lost focus.
      await tick();
      focusTarget?.focus();
    }
  };

  const title = $derived(
    view.kind === 'preview'
      ? t('version', { number: view.revision.revisionNumber })
      : view.kind === 'revert'
        ? t('revertTitle')
        : view.kind === 'restore'
          ? t('restoreTitle', { number: view.revision.revisionNumber })
          : t('title')
  );
  const description = $derived(
    view.kind === 'preview'
      ? t('publishedOn', {
          date: when(view.revision.createdAt),
          author: author(view.revision)
        })
      : view.kind === 'list'
        ? t('listDescription')
        : undefined
  );
</script>

{#snippet confirmFooter()}
  {#if view.kind === 'revert' || view.kind === 'restore'}
    {const target = $derived(view)}
    <button
      bind:this={focusTarget}
      class="button-secondary"
      type="button"
      aria-describedby="history-consequence"
      disabled={sending}
      onclick={() =>
        show(
          target.kind === 'restore' && returnTo?.startsWith('history-preview')
            ? { kind: 'preview', revision: target.revision }
            : { kind: 'list' }
        )}
    >
      {common('cancel')}
    </button>
    <button
      class="button-danger"
      type="button"
      aria-describedby="history-consequence"
      disabled={sending || busy}
      onclick={() =>
        send(
          target.kind === 'revert'
            ? `${base}/revert`
            : `${base}/revisions/${encodeURIComponent(target.revision.id)}/restore`
        )}
    >
      {#if sending}{target.kind === 'revert'
          ? t('reverting')
          : t('restoring')}{:else if target.kind === 'revert'}<Undo2
          aria-hidden="true"
        />{t('revertDraft')}{:else}<RotateCcw aria-hidden="true" />{t(
          'restoreVersion',
          { number: target.revision.revisionNumber }
        )}{/if}
    </button>
  {/if}
{/snippet}

<EditorDialog
  {title}
  {description}
  size="medium"
  closeLabel={t('closeHistory')}
  closeDisabled={sending}
  footer={view.kind === 'revert' || view.kind === 'restore'
    ? confirmFooter
    : undefined}
  {onclose}
>
  {#if view.kind === 'list'}
    <section class="history-published" aria-label={t('publishedPage')}>
      {#if !published}
        <p>
          {t('notPublishedYet')}
        </p>
      {:else if draftDiffers || unsaved}
        <p>{t('draftHasUnpublished')}</p>
        <button
          id="history-revert"
          class="button-secondary"
          type="button"
          onclick={() => show({ kind: 'revert' }, 'history-revert')}
        >
          <Undo2 aria-hidden="true" />{t('revertToPublished')}
        </button>
      {:else}
        <p>{t('draftMatches')}</p>
      {/if}
    </section>

    <h3 class="history-heading">{t('publishedVersions')}</h3>
    {#if loading}
      <p class="history-note">{t('loadingVersions')}</p>
    {:else if loadProblem}
      <p class="history-problem" role="alert">{loadProblem}</p>
    {:else if !revisions.length}
      <p class="history-note">
        {published ? t('noVersionsKept') : t('noVersionsYet')}
      </p>
    {:else}
      <ol class="history-list">
        {#each revisions as revision (revision.id)}
          <li>
            <div class="history-entry">
              <strong>
                {t('version', { number: revision.revisionNumber })}
              </strong>
              <span class="history-meta">
                {when(revision.createdAt)} · {author(revision)}
              </span>
              {#if revision.changes.length}<span class="history-changes">
                  {format.list(
                    revision.changes.map((change) => changeLabel(change))
                  )}
                </span>{/if}
            </div>
            <div class="history-actions">
              <button
                id={`history-preview-${revision.id}`}
                class="button-secondary"
                type="button"
                aria-label={t('previewVersion', {
                  number: revision.revisionNumber
                })}
                onclick={() => preview(revision)}
              >
                <Eye aria-hidden="true" />{t('preview')}
              </button>
              {#if isAdmin}<button
                  id={`history-restore-${revision.id}`}
                  class="button-secondary"
                  type="button"
                  aria-label={t('restoreVersion', {
                    number: revision.revisionNumber
                  })}
                  onclick={() =>
                    show(
                      { kind: 'restore', revision },
                      `history-restore-${revision.id}`
                    )}
                >
                  <RotateCcw aria-hidden="true" />{t('restore')}
                </button>{/if}
            </div>
          </li>
        {/each}
      </ol>
    {/if}
  {:else if view.kind === 'preview'}
    {const revision = $derived(view.revision)}
    <div class="history-step">
      <div class="history-step-actions">
        <button
          bind:this={focusTarget}
          class="button-secondary"
          type="button"
          onclick={() => show({ kind: 'list' })}
        >
          <ArrowLeft aria-hidden="true" />{t('allVersions')}
        </button>
        {#if isAdmin}<button
            class="button-secondary"
            type="button"
            onclick={() => show({ kind: 'restore', revision })}
          >
            <RotateCcw aria-hidden="true" />{t('restoreThisVersion')}
          </button>{/if}
      </div>
      {#if snapshotProblem}
        <p class="history-problem" role="alert">{snapshotProblem}</p>
      {:else if snapshot}
        <RevisionPreview {snapshot} changes={revision.changes} {surfaces} />
      {:else}
        <p class="history-note">{t('loadingVersion')}</p>
      {/if}
    </div>
  {:else}
    <div class="history-step">
      {#if view.kind === 'revert'}
        <p id="history-consequence">
          {t(unsaved ? 'revertConsequenceUnsaved' : 'revertConsequence')}
        </p>
      {:else}
        <p id="history-consequence">
          {t(unsaved ? 'restoreConsequenceUnsaved' : 'restoreConsequence', {
            number: view.revision.revisionNumber,
            date: when(view.revision.createdAt),
            author: author(view.revision)
          })}
        </p>
      {/if}
      {#if busy}<p class="history-note">
          {t('draftBeingSaved')}
        </p>{/if}
      {#if sendProblem}<p class="history-problem" role="alert">
          {sendProblem}
        </p>{/if}
    </div>
  {/if}
</EditorDialog>

<style>
  .history-published {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.75rem 1rem;
    border: 1px solid var(--cms-admin-line);
    border-radius: var(--cms-admin-radius-small);
    background: var(--cms-admin-subtle);
  }

  .history-published p,
  .history-step p {
    margin: 0;
  }

  .history-heading {
    margin: 1.25rem 0 0.5rem;
    font-size: 1rem;
  }

  .history-list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .history-list li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    padding: 0.75rem 0;
    border-top: 1px solid var(--cms-admin-line);
  }

  .history-entry {
    display: grid;
    gap: 0.15rem;
    min-inline-size: 0;
  }

  .history-meta,
  .history-changes,
  .history-note {
    color: var(--cms-admin-muted);
    font-size: 0.85rem;
  }

  .history-changes {
    color: var(--cms-admin-ink);
  }

  .history-actions,
  .history-step-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .history-step {
    display: grid;
    gap: 1rem;
  }

  .history-problem {
    margin: 0;
    color: var(--cms-admin-danger);
    font-weight: 650;
  }
</style>
