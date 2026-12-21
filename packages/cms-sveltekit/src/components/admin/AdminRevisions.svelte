<script lang="ts">
  import { enhanceForm } from '../../forms';
  import { cmsPath } from '../../kit-compat';
  import { Eye, History, RotateCcw } from '@lucide/svelte';
  import type { PageContent } from '@carlinacms/core/content-types';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import {
    useDefaultLabel,
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import EditorDialog from './EditorDialog.svelte';
  import RevisionPreview from './RevisionPreview.svelte';
  import { revisionsText } from './revisions.text';

  const t = useInterfaceText(revisionsText);
  const serverText = useServerText();
  const defaultLabel = useDefaultLabel();
  const tc = useInterfaceText(commonText);
  const format = useInterfaceFormat();

  interface Revision {
    id: string;
    number: number;
    createdAt: string;
    heading: string;
    createdByName: string | null;
    changes: { key: string; label: string }[];
  }

  const {
    data,
    form
  }: {
    data: Record<string, any>;
    form?: any;
  } = $props();

  const revisions = $derived((data.revisions ?? []) as Revision[]);
  // Editors may read the history; only an administrator may restore it.
  const canRestore = $derived(data.canRestore === true);
  const when = (value: string) => format.date(value);
  const author = (revision: Revision) =>
    revision.createdByName || t('formerUser');

  let previewing = $state<Revision | null>(null);
  let snapshot = $state<PageContent | null>(null);
  let previewProblem = $state('');
  let confirming = $state<Revision | null>(null);
  let restoring = $state(false);

  const openPreview = async (revision: Revision) => {
    previewing = revision;
    snapshot = null;
    previewProblem = '';
    try {
      const response = await fetch(
        `/api/admin/pages/${encodeURIComponent(data.page.id)}/revisions/${encodeURIComponent(revision.id)}`
      );
      if (!response.headers.get('content-type')?.includes('json'))
        throw new Error(t('sessionEnded'));
      const body = await response.json();
      if (!response.ok) throw new Error(body?.message);
      if (previewing?.id === revision.id) snapshot = body.revision?.snapshot;
    } catch (cause) {
      if (previewing?.id !== revision.id) return;
      previewProblem =
        (cause instanceof Error && cause.message) || t('versionLoadFailed');
    }
  };
</script>

<svelte:head>
  <title>
    {t('pageTitle', { heading: data.page.h1, site: data.siteName })}
  </title>
</svelte:head>

<header class="admin-page-heading" lang={format.language}>
  <div>
    <p class="eyebrow">{t('publishingHistory')}</p>
    <h1>{t('historyOfHeading', { heading: data.page.h1 })}</h1>
    <p>{t('introduction')}</p>
  </div>
  <a
    class="button-secondary"
    href={cmsPath(
      `/admin/edit/${data.page.locale}/${data.page.slug || '_home'}` as `/${string}`
    )}
  >
    <History aria-hidden="true" />{t('backToEditor')}
  </a>
</header>

<p class="form-status" aria-live="polite">
  {form?.message
    ? serverText({
        message: form.message,
        code: form.code,
        params: form.params
      })
    : ''}
</p>
<section class="editor-panel" lang={format.language}>
  <h2>{t('publishedVersions')}</h2>
  {#if revisions.length}
    <ul class="admin-list">
      {#each revisions as revision (revision.id)}
        <li>
          <div>
            <strong id={`version-${revision.id}`}>
              {t('versionHeading', {
                number: revision.number,
                heading: revision.heading
              })}
            </strong>
            <p>{when(revision.createdAt)} · {author(revision)}</p>
            {#if revision.changes.length}<p class="revision-changes">
                {t('changedList', {
                  changes: format.list(
                    revision.changes.map((change) =>
                      defaultLabel(`revision.${change.key}`, change.label)
                    )
                  )
                })}
              </p>{/if}
          </div>
          <div class="revision-actions">
            <button
              class="button-secondary"
              type="button"
              aria-describedby={`version-${revision.id}`}
              onclick={() => openPreview(revision)}
            >
              <Eye aria-hidden="true" />{t('preview')}
            </button>
            {#if canRestore}
              <button
                class="button-secondary"
                type="button"
                aria-describedby={`version-${revision.id}`}
                onclick={() => (confirming = revision)}
              >
                <RotateCcw aria-hidden="true" />{t('restoreAsDraft')}
              </button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {:else}
    <p>{t('noVersionsYet')}</p>
  {/if}
</section>

{#if previewing}
  {const revision = $derived(previewing)}
  <EditorDialog
    title={t('version', { number: revision.number })}
    description={t('publishedOn', {
      date: when(revision.createdAt),
      author: author(revision)
    })}
    size="medium"
    closeLabel={t('closePreview')}
    onclose={() => (previewing = null)}
  >
    {#if previewProblem}
      <p class="revision-problem" role="alert">{previewProblem}</p>
    {:else if snapshot}
      <RevisionPreview {snapshot} changes={revision.changes} />
    {:else}
      <p>{t('loadingVersion')}</p>
    {/if}
    {#snippet footer()}
      {#if canRestore}
        <button
          class="button-secondary"
          type="button"
          onclick={() => {
            previewing = null;
            confirming = revision;
          }}
        >
          <RotateCcw aria-hidden="true" />{t('restoreAsDraft')}
        </button>
      {/if}
    {/snippet}
  </EditorDialog>
{/if}

{#if confirming}
  {const revision = $derived(confirming)}
  <EditorDialog
    title={t('restoreTitle', { number: revision.number })}
    size="medium"
    closeLabel={tc('close')}
    closeDisabled={restoring}
    onclose={() => (confirming = null)}
  >
    <p class="revision-confirm">
      {t('restoreConsequence', {
        number: revision.number,
        date: when(revision.createdAt),
        author: author(revision)
      })}
    </p>
    {#snippet footer()}
      <button
        class="button-secondary"
        type="button"
        disabled={restoring}
        onclick={() => (confirming = null)}
      >
        {tc('cancel')}
      </button>
      <form
        method="POST"
        action="?/restore"
        {@attach enhanceForm(() => {
          restoring = true;
          return async ({ update }) => {
            await update();
            restoring = false;
            confirming = null;
          };
        })}
      >
        <input type="hidden" name="revisionId" value={revision.id} />
        <input type="hidden" name="lockVersion" value={data.page.lockVersion} />
        <button class="button-danger" type="submit" disabled={restoring}>
          <RotateCcw aria-hidden="true" />{restoring
            ? t('restoring')
            : t('restoreVersion', { number: revision.number })}
        </button>
      </form>
    {/snippet}
  </EditorDialog>
{/if}

<style>
  .revision-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .revision-changes {
    color: var(--cms-admin-ink);
  }

  .revision-confirm {
    margin: 0;
  }

  .revision-problem {
    margin: 0;
    color: var(--cms-admin-danger);
    font-weight: 650;
  }
</style>
