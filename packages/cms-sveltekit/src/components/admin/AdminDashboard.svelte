<script lang="ts">
  import StatusLabel from './StatusLabel.svelte';
  import { cmsPath } from '../../paths';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { dashboardText } from './dashboard.text';
  import { pageEditorText } from './page-editor.text';

  const t = useInterfaceText(dashboardText);
  const pageEditor = useInterfaceText(pageEditorText);
  const format = useInterfaceFormat();
  const { data }: { data: Record<string, any> } = $props();
  const reviewCount = $derived(
    data.pages.filter((item: any) => item.needsReview).length
  );
  const translationTarget = (item: any) =>
    item.sourcePageId
      ? item
      : data.pages.find((candidate: any) => candidate.sourcePageId === item.id);
  const publicationLabel = (page: any) =>
    page.isLive
      ? page.hasUnpublishedChanges
        ? pageEditor('liveWithDraftChanges')
        : pageEditor('live')
      : pageEditor('notPublished');
  const systemStatus = (status: string) =>
    status === 'healthy'
      ? t('systemHealthy')
      : status === 'degraded'
        ? t('systemDegraded')
        : status === 'unavailable'
          ? t('systemUnavailable')
          : status;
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
</script>

<svelte:head>
  <title>{t('pageTitle', { site: data.siteName })}</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<header class="admin-page-heading">
  <div>
    <h1>{t('heading')}</h1>
    <p>{t('introduction')}</p>
  </div>
  <a
    class="button-secondary"
    href={cmsPath(`/${data.primaryLocale}` as `/${string}`)}
  >
    {t('viewWebsite')}
  </a>
</header>

<dl class="dashboard-facts" aria-label={t('contentStatus')}>
  <div>
    <dt>{t('pagesLabel')}</dt>
    <dd>{data.pages.length}</dd>
  </div>
  <div>
    <dt>{t('pagesNeedingReviewLabel')}</dt>
    <dd>{reviewCount}</dd>
  </div>
  <div>
    <dt>{t('activeLanguagesLabel')}</dt>
    <dd>
      {data.locales.filter((locale: any) => locale.status === 'active').length}
    </dd>
  </div>
  <div>
    <dt>{t('systemStatusLabel')}</dt>
    <dd class={`system-${data.maintenance.status}`}>
      {systemStatus(data.maintenance.status)}
    </dd>
  </div>
</dl>

<section class="admin-section">
  <div class="section-title"><h2>{t('foundationHeading')}</h2></div>
  <div class="dashboard-foundation-grid">
    <article>
      <span>{t('organizationLabel')}</span>
      <strong>
        {data.presentation.brand?.payload?.organization?.name ?? data.siteName}
      </strong>
      <p>
        {data.presentation.brand?.payload?.media?.['public-logo']
          ? t('publicLogoFromMedia')
          : t('staticFallbackLogo')}
        ·
        {data.presentation.brand?.payload?.media?.['default-social-image']
          ? t('defaultSharedImageSet')
          : t('noDefaultSharedImage')}
      </p>
      <a href={cmsPath('/admin/brand')}>{t('manageBrand')}</a>
    </article>
    <article>
      <span>{t('themeLabel')}</span>
      <strong>
        {t('declaredTokens', {
          count: data.presentation.theme?.definition?.tokens?.length ?? 0
        })}
      </strong>
      <p>
        {t('themeWarnings', {
          count: data.presentation.theme?.issues?.length ?? 0
        })}
      </p>
      <a href={cmsPath('/admin/theme')}>{t('manageTheme')}</a>
    </article>
    <article>
      <span>{t('searchEnginesLabel')}</span>
      <strong>
        {data.presentation.seo?.payload?.indexingEnabled
          ? t('indexingEnabled')
          : t('indexingDisabled')}
      </strong>
      <p>
        <a href={cmsPath(data.presentation.robotsPath as `/${string}`)}>
          robots.txt
        </a>
        ·
        <a href={cmsPath(data.presentation.sitemapPath as `/${string}`)}>
          sitemap.xml
        </a>
      </p>
      <a href={cmsPath('/admin/seo')}>{t('manageSearchEngines')}</a>
    </article>
    <article>
      <span>{t('redirectsLabel')}</span>
      <strong>
        {t('activeRedirects', { count: data.presentation.redirects.active })}
      </strong>
      <p>
        {t('configuredRedirects', {
          count: data.presentation.redirects.total
        })}
      </p>
      <a href={cmsPath('/admin/redirects')}>{t('manageRedirects')}</a>
    </article>
  </div>
</section>

{#if data.maintenance.issues?.length}
  <section class="warning-summary" aria-labelledby="maintenance-heading">
    <h2 id="maintenance-heading">{t('needsAttention')}</h2>
    <ul>
      {#each data.maintenance.issues as issue, index (index)}
        <li>{issue}</li>
      {/each}
    </ul>
  </section>
{/if}

<section class="admin-section">
  <div class="section-title">
    <h2>{t('pagesHeading')}</h2>
    <a href={cmsPath('/admin/pages')}>{t('viewAllPages')}</a>
  </div>
  <ul class="admin-list dashboard-pages">
    {#each data.pages.slice(0, 8) as item (item.id)}
      {const target = $derived(translationTarget(item))}
      <li>
        <div>
          <h3>{item.h1}</h3>
          <p>
            {localeName(item.locale, 'standalone')} · /{item.locale}/{item.slug}
          </p>
        </div>
        <div class="dashboard-page-status">
          <StatusLabel
            kind={item.isLive
              ? item.hasUnpublishedChanges
                ? 'changed'
                : 'published'
              : 'draft'}
          >
            {publicationLabel(item)}
          </StatusLabel>
          {#if item.needsReview}
            <StatusLabel kind="attention">{t('needsReview')}</StatusLabel>
          {/if}
        </div>
        <div class="paired-actions">
          <a
            href={cmsPath(
              `/admin/edit/${item.locale}/${item.slug || '_home'}` as `/${string}`
            )}
          >
            {t('editPage')}
          </a>
          {#if target}
            <a
              href={cmsPath(
                `/admin/edit/${target.locale}/${target.slug || '_home'}?translation=1` as `/${string}`
              )}
            >
              {pageEditor('translateReview')}
            </a>
          {/if}
        </div>
      </li>
    {/each}
  </ul>
</section>
