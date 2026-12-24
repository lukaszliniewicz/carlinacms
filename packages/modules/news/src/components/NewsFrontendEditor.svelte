<script lang="ts">
  import { Newspaper, Plus, X } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { newsEditorText } from './news-editor.text';

  const t = useInterfaceText(newsEditorText);
  const common = useInterfaceText(commonText);
  const format = useInterfaceFormat();

  const {
    data,
    editorStylesheetUrl
  }: {
    data: Record<string, any>;
    editorStylesheetUrl?: string;
  } = $props();
  // Languages are named in the interface language; a site's own name is the
  // fallback for a language the browser cannot name.
  const localeName = (code: string) => {
    const name = format.languageName(code);
    return name === code
      ? (data.locales?.find((locale: any) => locale.code === code)
          ?.nativeName ?? name)
      : name;
  };
  let open = $state(false);
  let h1 = $state('');
  let slug = $state('');
  let slugTouched = $state(false);
  let introduction = $state('');
  let authorName = $state(String(untrack(() => data.user?.name ?? '')));
  let attributionMode = $state<'none' | 'byline'>('byline');
  let featured = $state(false);
  let busy = $state(false);
  let message = $state('');

  const slugify = (value: string) =>
    value
      .normalize('NFKD')
      .replace(/[łŁ]/g, 'l')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 180);

  const titleInput = (event: Event) => {
    h1 = (event.currentTarget as HTMLInputElement).value;
    if (!slugTouched) slug = slugify(h1);
  };

  const createArticle = async (event: SubmitEvent) => {
    event.preventDefault();
    busy = true;
    message = '';
    try {
      const response = await fetch('/api/admin/articles', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          h1,
          slug,
          introduction,
          attributionMode,
          authorName,
          featured
        })
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.message ?? t('couldNotCreateArticle'));
      window.location.assign(result.editUrl);
    } catch (cause) {
      message =
        cause instanceof Error ? cause.message : t('couldNotCreateArticle');
      busy = false;
    }
  };
</script>

<svelte:head>
  {#if editorStylesheetUrl}
    <link rel="stylesheet" href={editorStylesheetUrl} data-editor-stylesheet />
  {/if}
</svelte:head>

<section
  class="news-frontend-editor"
  lang={format.language}
  aria-label={t('newsEditing')}
>
  <div class="news-editor-summary">
    <div>
      <Newspaper aria-hidden="true" /><span>
        <strong>{t('newsEditing')}</strong><small>{t('draftsVisible')}</small>
      </span>
    </div>
    <button
      class="button-primary"
      type="button"
      aria-expanded={open}
      onclick={() => (open = !open)}
    >
      {#if open}<X aria-hidden="true" />{common('close')}{:else}<Plus
          aria-hidden="true"
        />{t('newArticle')}{/if}
    </button>
  </div>
  {#if open}
    <form class="news-create-form" onsubmit={createArticle}>
      <header>
        <div>
          <h2>{t('createOriginalArticle')}</h2>
          <p>
            {t('originalDraftHelp', {
              language: localeName(data.primaryLocale)
            })}
          </p>
        </div>
      </header>
      <div class="news-create-grid">
        <div class="field">
          <label for="frontend-article-title">{t('headline')}</label><input
            id="frontend-article-title"
            value={h1}
            oninput={titleInput}
            maxlength="255"
            required
          />
        </div>
        <div class="field">
          <label for="frontend-article-slug">{t('address')}</label>
          <div class="slug-field">
            <span>/{data.primaryLocale}/{data.newsSlug}/</span><input
              id="frontend-article-slug"
              bind:value={slug}
              oninput={() => (slugTouched = true)}
              pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
              maxlength="180"
              required
            />
          </div>
        </div>
        <div class="field">
          <label for="frontend-article-attribution">
            {t('authorship')}
          </label><select
            id="frontend-article-attribution"
            bind:value={attributionMode}
          >
            <option value="byline">{t('nameOnly')}</option><option value="none">
              {t('noAuthorAttribution')}
            </option>
          </select>
        </div>
        <div class="field">
          <label for="frontend-article-author">{t('authorByline')}</label><input
            id="frontend-article-author"
            bind:value={authorName}
            maxlength="180"
          />
        </div>
        <div class="field news-introduction-field">
          <label for="frontend-article-introduction">
            {t('introduction')}
          </label><textarea
            id="frontend-article-introduction"
            bind:value={introduction}
            rows="4"
            maxlength="1000"
            required></textarea>
        </div>
      </div>
      <div class="news-create-actions">
        <label class="checkbox-field">
          <input type="checkbox" bind:checked={featured} /><span>
            {t('featureThisArticle')}
          </span>
        </label>
        <button class="button-primary" type="submit" disabled={busy}>
          <Plus aria-hidden="true" />{busy
            ? t('creating')
            : t('createAndEditArticle')}
        </button>
      </div>
      {#if message}<p class="form-status" role="alert">{message}</p>{/if}
      <p class="news-publish-help">
        {(data.canPublish ?? data.isAdmin)
          ? t('publishHelpAdmin')
          : t('publishHelpDraft')}
      </p>
    </form>
  {/if}
</section>

<style>
  .news-frontend-editor {
    max-width: 82rem;
    margin: 0 auto 2.5rem;
    color: var(--cms-admin-ink, #071633);
  }
  .news-editor-summary,
  .news-create-form {
    background: var(--cms-admin-panel, #ffffff);
    border: 1px solid var(--cms-admin-line, #aeb9ca);
    box-shadow: var(--cms-admin-shadow, 0 1rem 3rem rgb(7 22 51 / 8%));
  }
  .news-editor-summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 1rem 1.25rem;
  }
  .news-editor-summary > div {
    display: flex;
    align-items: center;
    gap: 0.8rem;
  }
  .news-editor-summary > div :global(svg) {
    color: var(--cms-admin-link, var(--cms-accent, #3159a6));
  }
  .news-editor-summary span {
    display: grid;
    gap: 0.1rem;
  }
  .news-editor-summary small {
    color: var(--cms-admin-muted, rgb(7 22 51 / 62%));
  }
  .news-create-form {
    display: grid;
    gap: 1.25rem;
    margin-top: 0.75rem;
    padding: clamp(1.25rem, 3vw, 2rem);
  }
  .news-create-form h2 {
    margin: 0;
    font-family: var(--cms-admin-heading-font, var(--font-heading, inherit));
    font-size: clamp(1.5rem, 3vw, 2.2rem);
  }
  .news-create-form p {
    margin: 0.35rem 0 0;
  }
  .news-create-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1rem;
  }
  .news-introduction-field {
    grid-column: 1 / -1;
  }
  .slug-field {
    display: flex;
    align-items: stretch;
    border: 1px solid var(--cms-admin-line, #aeb9ca);
    background: var(--cms-admin-subtle, #f5f7fb);
  }
  .slug-field:focus-within {
    outline: 2px solid var(--cms-admin-link, var(--cms-accent, #3159a6));
    outline-offset: 2px;
  }
  .slug-field span {
    display: flex;
    align-items: center;
    padding: 0 0.7rem;
    color: var(--cms-admin-muted, rgb(7 22 51 / 62%));
    font-size: 0.86rem;
    white-space: nowrap;
  }
  .slug-field input {
    min-width: 0;
    border: 0;
    outline: 0;
  }
  .news-create-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }
  .news-publish-help {
    color: var(--cms-admin-muted, rgb(7 22 51 / 62%));
    font-size: 0.88rem;
  }
  @media (max-width: 720px) {
    .news-editor-summary,
    .news-create-actions {
      align-items: stretch;
      flex-direction: column;
    }
    .news-create-grid {
      grid-template-columns: 1fr;
    }
    .news-introduction-field {
      grid-column: auto;
    }
    .slug-field {
      display: grid;
    }
    .slug-field span {
      padding: 0.65rem 0.7rem 0;
    }
  }
</style>
