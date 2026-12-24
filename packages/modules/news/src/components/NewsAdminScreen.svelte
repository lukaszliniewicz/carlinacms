<script lang="ts">
  import StatusLabel from '@carlinacms/sveltekit/components/admin/StatusLabel.svelte';
  import { cmsPath } from '@carlinacms/sveltekit/paths';
  import MediaPicker, {
    type MediaPickerAsset
  } from '@carlinacms/sveltekit/components/admin/MediaPicker.svelte';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import {
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { serverTextParts } from '@carlinacms/sveltekit/i18n/server-text';
  import { newsAdminText } from './news-admin.text';

  const t = useInterfaceText(newsAdminText);
  const common = useInterfaceText(commonText);
  const serverText = useServerText();
  const format = useInterfaceFormat();

  const { data, form }: { data: any; form?: any } = $props();
  // Languages are named in the interface language; a site's own name is the
  // fallback for a language the browser cannot name.
  const localeName = (
    code: string,
    use: 'inline' | 'standalone' = 'inline'
  ) => {
    const name = format.languageName(code, use);
    const bare =
      use === 'standalone'
        ? code.charAt(0).toUpperCase() + code.slice(1)
        : code;
    return name === code || name === bare
      ? (data.locales?.find((locale: any) => locale.code === code)
          ?.nativeName ?? name)
      : name;
  };
  const scheduleFor = (pageId: string) =>
    data.schedules.find(
      (schedule: any) =>
        schedule.pageId === pageId &&
        !schedule.cancelledAt &&
        !schedule.completedAt
    );
  const formatDate = (value: string | Date) => format.date(value);
  const prepareSchedule = (event: SubmitEvent) => {
    const scheduleForm = event.currentTarget as HTMLFormElement;
    const localInput = scheduleForm.elements.namedItem(
      'publishAt'
    ) as HTMLInputElement | null;
    const isoInput = scheduleForm.elements.namedItem(
      'publishAtIso'
    ) as HTMLInputElement | null;
    if (localInput?.value && isoInput)
      isoInput.value = new Date(localInput.value).toISOString();
  };
  const localizedAuthor = (profile: any, locale: string) =>
    profile.localizations?.find((item: any) => item.locale === locale) ??
    profile.localizations?.find(
      (item: any) => item.locale === data.primaryLocale
    ) ??
    profile.localizations?.[0];
  const authorLabel = (profile: any, locale = data.primaryLocale) =>
    localizedAuthor(profile, locale)?.displayName ?? t('unnamedProfile');
  let portraitMediaId = $derived(String(data.ownAuthor?.portraitMediaId ?? ''));
  const choosePortrait = (asset: MediaPickerAsset) => {
    portraitMediaId = asset.id;
  };
</script>

<svelte:head>
  <title
    >{data.editorName
      ? t('pageTitle', { editorName: data.editorName })
      : t('pageTitleFallback')}</title
  >
</svelte:head>
<header class="admin-page-heading">
  <div>
    <h1>{t('heading')}</h1>
    <p>{t('pageIntroduction')}</p>
  </div>
</header>
{#if form?.message}<div
    class={{ 'warning-summary': form.success, 'error-summary': !form.success }}
    role="status"
  >
    {serverText({ message: form.message, ...serverTextParts(form) })}
  </div>{/if}

<section class="editor-panel news-author-profile">
  <div class="section-title">
    <div>
      <h2>{t('yourAuthorProfile')}</h2>
      <p>{t('authorProfileHelp')}</p>
    </div>
  </div>
  <div class="author-profile-grid">
    <div class="author-portrait-picker">
      <MediaPicker
        onchoose={choosePortrait}
        selectedIds={portraitMediaId ? [portraitMediaId] : []}
        sourceLocale={data.primaryLocale}
        targetLocale={data.primaryLocale}
        locales={data.locales}
        compact
      />
      {#if portraitMediaId}
        <button
          class="text-button"
          type="button"
          onclick={() => (portraitMediaId = '')}
        >
          {t('removePortrait')}
        </button>
      {/if}
    </div>
    <div class="author-localizations">
      {#each data.locales as locale (locale.code)}
        {const localization = $derived(
          data.ownAuthor
            ? localizedAuthor(data.ownAuthor, locale.code)
            : undefined
        )}
        <form
          method="POST"
          action="?/saveAuthor"
          class="author-localization-form"
        >
          <input
            type="hidden"
            name="profileId"
            value={data.ownAuthor?.id ?? ''}
          />
          <input
            type="hidden"
            name="lockVersion"
            value={data.ownAuthor?.lockVersion ?? ''}
          />
          <input type="hidden" name="locale" value={locale.code} />
          <input type="hidden" name="portraitMediaId" value={portraitMediaId} />
          <h3>{localeName(locale.code, 'standalone')}</h3>
          <label>
            {t('publicName')}
            <input
              name="displayName"
              value={localization?.displayName ?? data.user?.name ?? ''}
              maxlength="180"
              required
            />
          </label>
          <label>
            {t('shortBiography')}
            <textarea name="biographyHtml" rows="4" maxlength="20000"
              >{localization?.biographyHtml ?? ''}</textarea
            >
          </label>
          <label>
            {t('portraitImageDescription')}
            <input
              name="portraitAlt"
              value={localization?.portraitAlt ?? ''}
              maxlength="500"
              required={Boolean(portraitMediaId)}
            />
          </label>
          {#if data.people?.length}
            <label>
              {t('connectedPersonOptional')}
              <select name="personReference">
                <option value="">{t('useNewsProfile')}</option>
                {#each data.people as person (person.reference)}
                  <option
                    value={person.reference}
                    selected={person.reference ===
                      data.ownAuthor?.personReference}
                  >
                    {person.displayName}
                  </option>
                {/each}
              </select>
            </label>
          {:else}
            <input
              type="hidden"
              name="personReference"
              value={data.ownAuthor?.personReference ?? ''}
            />
          {/if}
          <button class="button-secondary" type="submit">
            {t('saveProfileInLanguage', {
              language: localeName(locale.code)
            })}
          </button>
        </form>
      {/each}
    </div>
  </div>
</section>

<section class="editor-panel bilingual-page-create">
  <div class="section-title">
    <div>
      <h2>{t('newOriginalArticle')}</h2>
      <p>
        {t('originalDraftHelp', {
          language: localeName(data.primaryLocale)
        })}
      </p>
    </div>
  </div>
  <form method="POST" action="?/create" class="source-page-create">
    <div class="field">
      <label for="article-title">{t('headline')}</label><input
        id="article-title"
        name="h1"
        value={form?.values?.h1 ?? ''}
        maxlength="255"
        required
      />
    </div>
    <div class="field">
      <label for="article-slug">
        {t('addressAfter', {
          code: data.primaryLocale,
          newsSlug: data.newsSlug
        })}
      </label><input
        id="article-slug"
        name="slug"
        value={form?.values?.slug ?? ''}
        pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
        placeholder={t('articleAddressPlaceholder')}
        required
      />
    </div>
    <div class="field">
      <label for="article-attribution">{t('authorship')}</label>
      <select id="article-attribution" name="attributionMode">
        {#if data.ownAuthor}<option value="profile" selected>
            {t('fullAuthorProfile')}
          </option>{/if}
        <option value="byline" selected={!data.ownAuthor}>
          {t('nameOnly')}
        </option>
        <option value="none">{t('noAuthorAttribution')}</option>
      </select>
    </div>
    <div class="field">
      <label for="article-author-profile">{t('authorProfile')}</label>
      <select id="article-author-profile" name="authorProfileId">
        <option value="">{t('noProfile')}</option>
        {#each data.authors as author (author.id)}
          <option value={author.id} selected={author.id === data.ownAuthor?.id}>
            {authorLabel(author)}
          </option>
        {/each}
      </select>
    </div>
    <div class="field">
      <label for="article-author">{t('authorNameWithoutProfile')}</label><input
        id="article-author"
        name="authorName"
        value={form?.values?.authorName ?? data.user?.name ?? ''}
        maxlength="180"
      />
    </div>
    <div class="field source-introduction">
      <label for="article-introduction">{t('introduction')}</label><textarea
        id="article-introduction"
        name="introduction"
        rows="3"
        maxlength="1000"
        required>{form?.values?.introduction ?? ''}</textarea
      >
    </div>
    <label class="checkbox-field">
      <input type="checkbox" name="featured" />
      {t('featureThisArticle')}
    </label>
    <button class="button-primary" type="submit">
      {t('createArticleDraft')}
    </button>
  </form>
</section>

<section class="admin-section">
  <div class="section-title">
    <div>
      <h2>{t('articleGroups')}</h2>
      <span>{t('articleCount', { count: data.groups.length })}</span>
    </div>
  </div>
  {#if data.groups.length}
    <div class="news-admin-list">
      {#each data.groups as group (group.id)}
        {const source = $derived(group.pages[data.primaryLocale])}
        <article class={{ 'archived-entry': Boolean(group.entry?.archivedAt) }}>
          <header>
            <div>
              <span class="plain-label">
                {group.entry?.featured
                  ? group.entry?.archivedAt
                    ? t('featuredArchived')
                    : t('featuredArticle')
                  : group.entry?.archivedAt
                    ? t('archived')
                    : t('article')}
              </span>
              <h3>{source?.h1 ?? t('originalMissing')}</h3>
              {#if group.entry?.firstPublishedAt}<p>
                  {t('firstPublished', {
                    date: formatDate(group.entry.firstPublishedAt)
                  })}
                </p>{/if}
            </div>
            {#if source}<a
                class="button-secondary"
                href={cmsPath(
                  `/admin/edit/${source.locale}/${source.slug}` as `/${string}`
                )}
              >
                {t('openSideBySide')}
              </a>{/if}
          </header>
          <form method="POST" action="?/metadata" class="article-metadata-form">
            <input type="hidden" name="pageGroupId" value={group.id} /><input
              type="hidden"
              name="lockVersion"
              value={group.entry?.lockVersion ?? 1}
            />
            <label>
              {t('authorship')}
              <select name="attributionMode">
                <option
                  value="none"
                  selected={group.entry?.attributionMode === 'none'}
                >
                  {t('noAuthorAttribution')}
                </option>
                <option
                  value="byline"
                  selected={group.entry?.attributionMode === 'byline' ||
                    (!group.entry?.attributionMode && group.entry?.authorName)}
                >
                  {t('nameOnly')}
                </option>
                <option
                  value="profile"
                  selected={group.entry?.attributionMode === 'profile'}
                >
                  {t('fullAuthorProfile')}
                </option>
              </select>
            </label>
            <label>
              {t('authorProfile')}
              <select name="authorProfileId">
                <option value="">{t('noProfile')}</option>
                {#each data.authors as author (author.id)}
                  <option
                    value={author.id}
                    selected={author.id === group.entry?.authorProfileId}
                  >
                    {authorLabel(author)}
                  </option>
                {/each}
              </select>
            </label>
            <label>
              {t('authorNameWithoutProfile')}<input
                name="authorName"
                value={group.entry?.authorName ?? ''}
                maxlength="180"
              />
            </label>
            <label class="checkbox-field">
              <input
                type="checkbox"
                name="featured"
                checked={group.entry?.featured}
              />
              {t('featured')}
            </label>
            <button class="button-secondary" type="submit">
              {t('saveArticleDetails')}
            </button>
          </form>
          <div class="article-locale-list">
            {#each data.locales as locale (locale.code)}
              {const page = $derived(group.pages[locale.code])}
              {#if page}
                {const schedule = $derived(scheduleFor(page.id))}
                {const translationNeedsReview = $derived(
                  Boolean(
                    page.sourcePageId &&
                    (page.needsReview || page.translationStatus !== 'current')
                  )
                )}
                <section>
                  <div>
                    <strong>
                      {localeName(locale.code, 'standalone')}
                    </strong><StatusLabel
                      kind={page.isLive
                        ? page.hasUnpublishedChanges
                          ? 'changed'
                          : 'published'
                        : 'draft'}
                    >
                      {page.isLive
                        ? page.hasUnpublishedChanges
                          ? t('publishedWithDraftChanges')
                          : t('published')
                        : t('notPublished')}
                    </StatusLabel><span>
                      /{page.locale}/{data.newsSlug}/{page.slug}
                    </span>
                  </div>
                  <div class="paired-actions">
                    <a
                      href={cmsPath(
                        `/admin/edit/${page.locale}/${page.slug}${page.sourcePageId ? '?translation=1' : ''}` as `/${string}`
                      )}
                    >
                      {common('edit')}
                    </a><a
                      href={cmsPath(
                        `/${page.locale}/${data.newsSlug}/${page.slug}?edit=1` as `/${string}`
                      )}
                    >
                      {t('preview')}
                    </a>
                  </div>
                  {#if schedule}<p class="schedule-notice">
                      {t('scheduledFor', {
                        date: formatDate(schedule.publishAt)
                      })}
                    </p>
                    <form method="POST" action="?/cancelSchedule">
                      <input
                        type="hidden"
                        name="pageId"
                        value={page.id}
                      /><input
                        type="hidden"
                        name="lockVersion"
                        value={page.lockVersion}
                      /><input
                        type="hidden"
                        name="scheduleVersion"
                        value={page.scheduleVersion ?? schedule.version ?? 0}
                      /><button class="text-button" type="submit">
                        {t('cancelSchedule')}
                      </button>
                    </form>
                  {:else if data.canPublish ?? data.isAdmin}<form
                      method="POST"
                      action="?/schedule"
                      class="schedule-form"
                      onsubmit={prepareSchedule}
                    >
                      <input
                        type="hidden"
                        name="pageId"
                        value={page.id}
                      /><input
                        type="hidden"
                        name="lockVersion"
                        value={page.lockVersion}
                      /><input
                        type="hidden"
                        name="scheduleVersion"
                        value={page.scheduleVersion ?? 0}
                      /><input type="hidden" name="publishAtIso" /><label>
                        {t('publishAtLocalTime')}<input
                          type="datetime-local"
                          name="publishAt"
                          required
                        />
                      </label>{#if translationNeedsReview && data.translationReviewPolicy === 'advisory'}<label
                          class="check-field"
                        >
                          <input
                            type="checkbox"
                            name="reviewDecision"
                            value="publish_anyway"
                          /><span>{t('scheduleDespiteReview')}</span>
                        </label>{:else if translationNeedsReview && data.translationReviewPolicy === 'required'}<p
                          class="schedule-notice"
                        >
                          {t('completeTranslationReview')}
                        </p>{/if}<button
                        class="button-secondary"
                        type="submit"
                        disabled={translationNeedsReview &&
                          data.translationReviewPolicy === 'required'}
                      >
                        {t('schedule')}
                      </button>
                    </form>{/if}
                  {#if (data.canPublish ?? data.isAdmin) && page.isLive}<form
                      method="POST"
                      action="?/unpublish"
                    >
                      <input
                        type="hidden"
                        name="pageId"
                        value={page.id}
                      /><input
                        type="hidden"
                        name="lockVersion"
                        value={page.lockVersion}
                      /><button class="text-button danger-text" type="submit">
                        {t('unpublish')}
                      </button>
                    </form>{/if}
                </section>
              {:else if source && locale.code !== data.primaryLocale}
                <section>
                  <div>
                    <strong>
                      {localeName(locale.code, 'standalone')}
                    </strong><StatusLabel>
                      {t('noTranslationYet')}
                    </StatusLabel>
                  </div>
                  <form
                    method="POST"
                    action="?/createTranslation"
                    class="translation-create-form"
                  >
                    <input
                      type="hidden"
                      name="sourcePageId"
                      value={source.id}
                    /><input
                      type="hidden"
                      name="targetLocale"
                      value={locale.code}
                    />
                    <label for={`article-slug-${group.id}-${locale.code}`}>
                      {t('addressAfter', {
                        code: locale.code,
                        newsSlug: data.newsSlug
                      })}
                    </label>
                    <input
                      id={`article-slug-${group.id}-${locale.code}`}
                      name="targetSlug"
                      pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                      placeholder={t('translatedAddressPlaceholder')}
                      required
                    />
                    <button class="button-secondary" type="submit">
                      {t('createTranslationInLanguage', {
                        language: localeName(locale.code)
                      })}
                    </button>
                  </form>
                </section>
              {/if}
            {/each}
          </div>
          {#if data.canPublish ?? data.isAdmin}<form
              method="POST"
              action="?/archive"
            >
              <input type="hidden" name="pageGroupId" value={group.id} /><input
                type="hidden"
                name="lockVersion"
                value={group.entry?.lockVersion ?? 1}
              /><input
                type="hidden"
                name="archived"
                value={group.entry?.archivedAt ? 'false' : 'true'}
              /><button class="text-button danger-text" type="submit">
                {group.entry?.archivedAt
                  ? t('restoreArticle')
                  : t('archiveArticle')}
              </button>
            </form>{/if}
        </article>
      {/each}
    </div>
  {:else}<p>{t('noArticleDrafts')}</p>{/if}
</section>

<style>
  .news-admin-list {
    display: grid;
    gap: 1.5rem;
  }
  .news-admin-list > article {
    padding: clamp(1.2rem, 3vw, 2rem);
    background: var(--cms-admin-panel, #ffffff);
    border: 1px solid var(--cms-admin-line, #dfe4ec);
    border-radius: var(--cms-admin-radius-small);
  }
  .news-admin-list > article > header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
  }
  .news-admin-list h3 {
    margin: 0.35rem 0;
    font-size: 1.5rem;
  }
  .archived-entry {
    opacity: 0.7;
  }
  .article-metadata-form {
    display: grid;
    grid-template-columns: minmax(12rem, 1fr) auto auto;
    align-items: end;
    gap: 1rem;
    margin: 1.2rem 0;
    padding: 1rem;
    background: var(--cms-admin-subtle, #f5f7fb);
  }
  .article-metadata-form > label:not(.checkbox-field) {
    display: grid;
    gap: 0.35rem;
    font-weight: 600;
  }
  .article-locale-list {
    display: grid;
    gap: 0.75rem;
  }
  .article-locale-list > section {
    display: grid;
    gap: 0.65rem;
    padding: 1rem;
    border: 1px solid var(--cms-admin-line, #dfe4ec);
  }
  .article-locale-list > section > div:first-child {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.65rem;
  }
  .schedule-form {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 0.75rem;
  }
  .schedule-form label {
    display: grid;
    gap: 0.3rem;
    font-weight: 600;
  }
  .schedule-notice {
    margin: 0;
    color: var(--cms-admin-link, var(--cms-accent, #3159a6));
    font-weight: 600;
  }
  .danger-text {
    color: var(--cms-admin-danger, #a21a1a);
  }
  .author-profile-grid {
    display: grid;
    grid-template-columns: minmax(16rem, 0.7fr) minmax(0, 2fr);
    gap: 1.5rem;
  }
  .author-localizations {
    display: grid;
    gap: 1rem;
  }
  .author-localization-form {
    display: grid;
    gap: 0.8rem;
    padding: 1rem;
    border: 1px solid var(--cms-admin-line, #dfe4ec);
  }
  .author-localization-form h3 {
    margin: 0;
  }
  .author-localization-form label {
    display: grid;
    gap: 0.35rem;
    font-weight: 600;
  }
  .author-portrait-picker {
    min-width: 0;
  }
  @media (max-width: 720px) {
    .news-admin-list > article > header {
      display: grid;
    }
    .article-metadata-form {
      grid-template-columns: 1fr;
      align-items: stretch;
    }
    .author-profile-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
