<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/paths';
  import ResponsiveImage from '@carlinacms/sveltekit/components/ResponsiveImage.svelte';
  import SeoHead from '@carlinacms/sveltekit/components/SeoHead.svelte';
  import SiteHeader from '@carlinacms/sveltekit/components/SiteHeader.svelte';
  import { interpolateMessage } from '@carlinacms/sveltekit/i18n/messages';
  import type { SiteDefinition } from '@carlinacms/core/site-definition';
  import type { ResolvedBrandProfile } from '@carlinacms/core/brand';
  import type { SiteSeoPayload } from '@carlinacms/core/site-seo';
  import { newsArticlePath, newsIndexPath } from '../paths';

  const {
    data,
    site,
    brand,
    resolvedBrand,
    siteSeo,
    siteUrl,
    editorStylesheetUrl,
    footer
  }: {
    data: Record<string, any>;
    site: Pick<SiteDefinition, 'name' | 'organization'>;
    brand?: {
      name: string;
      logo?: { path: string; width: number; height: number };
    };
    resolvedBrand?: ResolvedBrandProfile;
    siteSeo?: SiteSeoPayload;
    siteUrl?: string;
    editorStylesheetUrl?: string;
    footer?: import('svelte').Snippet;
  } = $props();
  const formatDate = (value: string) =>
    new Intl.DateTimeFormat(data.locale, { dateStyle: 'long' }).format(
      new Date(value)
    );
  const indexPath = $derived(newsIndexPath(data.locale, data.newsSlug));
</script>

<SeoHead
  page={data.listingPage}
  alternates={data.alternates}
  settings={data.settings}
  {site}
  organization={data.organization}
  locales={data.locales}
  primaryLocale={data.primaryLocale}
  brand={resolvedBrand}
  {siteSeo}
  {siteUrl}
/>
<svelte:head>
  <link
    rel="alternate"
    type="application/atom+xml"
    title={`${data.messages.news} — Atom`}
    href={`${indexPath}/feed.xml`}
  />
  <link
    rel="alternate"
    type="application/feed+json"
    title={`${data.messages.news} — JSON Feed`}
    href={`${indexPath}/feed.json`}
  />
</svelte:head>
<SiteHeader
  locale={data.locale}
  navigation={data.navigation}
  alternates={data.alternates}
  locales={data.locales}
  messages={data.messages}
  currentPath={indexPath}
  user={data.user}
  editMode={data.editMode}
  {brand}
/>
<main id="main-content" class="news-main">
  {#if data.editMode}
    {#await import('./NewsFrontendEditor.svelte')}
      <div class="news-editor-loading" aria-busy="true"></div>
    {:then editor}
      <editor.default {data} {editorStylesheetUrl} />
    {/await}
  {/if}
  <header class="news-heading">
    <p class="eyebrow">{site.name}</p>
    <h1>{data.messages.news}</h1>
    <p>{data.messages.newsIntroduction}</p>
  </header>
  {#if data.items.length}
    <section class="article-grid" aria-label={data.messages.news}>
      {#each data.items as article, index (article.id)}
        {const articleHref = $derived(
          `${newsArticlePath(data.locale, article.slug, data.newsSlug)}${data.editMode ? '?edit=1' : ''}`
        )}
        <article
          class={{ 'featured-article': article.featured && index === 0 }}
        >
          {#if article.hero}<a
              class="article-card-image"
              href={cmsPath(articleHref as `/${string}`)}
              tabindex="-1"
              aria-hidden="true"
            >
              <ResponsiveImage
                src={article.hero}
                source={article.heroMedia}
                alt=""
                width={1000}
                height={625}
                sizes={article.featured && index === 0
                  ? '(min-width: 900px) 55vw, 100vw'
                  : '(min-width: 900px) 30vw, 100vw'}
                loading={index < 3 ? 'eager' : 'lazy'}
              />
            </a>{/if}
          <div class="article-card-copy">
            <p class="article-card-meta">
              <time datetime={article.firstPublishedAt}>
                {formatDate(article.firstPublishedAt)}
              </time>{#if article.authorName}<span>
                  {interpolateMessage(data.messages.byAuthor, {
                    name: article.authorName
                  })}
                </span>{/if}
            </p>
            <h2>
              <a href={cmsPath(articleHref as `/${string}`)}>{article.title}</a>
            </h2>
            <p>{article.introduction}</p>
            {#if data.editMode}
              {#await import('./NewsEditArticleLink.svelte')}
                <span class="article-read-more" aria-busy="true"></span>
              {:then editLink}
                <editLink.default href={articleHref as `/${string}`} />
              {/await}
            {:else}
              <a
                class="article-read-more"
                href={cmsPath(articleHref as `/${string}`)}
              >
                {data.messages.readArticle}<span aria-hidden="true"> →</span>
              </a>
            {/if}
          </div>
        </article>
      {/each}
    </section>
    {#if data.nextCursor}<nav
        class="news-pagination"
        aria-label={data.messages.olderArticles}
      >
        <a
          class="button-secondary"
          href={cmsPath(
            (indexPath +
              `?cursor=${encodeURIComponent(data.nextCursor)}`) as `/${string}`
          )}
          rel="next"
        >
          {data.messages.olderArticles}
        </a>
      </nav>{/if}
  {:else}<p class="news-empty">{data.messages.noArticles}</p>{/if}
</main>
{@render footer?.()}

<style>
  .news-main {
    min-height: 70vh;
    padding: clamp(6rem, 13vw, 10rem) clamp(1.25rem, 6vw, 6rem) 6rem;
    background: var(--cms-color-surface, var(--cms-color-background, #f5f7fb));
  }
  .news-heading {
    max-width: 58rem;
    margin: 0 auto clamp(3rem, 7vw, 5.5rem);
  }
  .news-editor-loading {
    max-width: 82rem;
    margin: 0 auto 2rem;
  }
  .news-heading h1 {
    margin: 0.15rem 0 1rem;
    color: var(--cms-accent, var(--cms-color-primary, #3159a6));
    font-family: var(
      --font-heading,
      var(--cms-typography-heading-font, inherit)
    );
    font-size: clamp(3rem, 8vw, 6.8rem);
    line-height: 0.95;
    letter-spacing: -0.065em;
  }
  .news-heading > p:last-child {
    max-width: 44rem;
    margin: 0;
    color: color-mix(in srgb, var(--cms-color-text, #071633) 72%, transparent);
    font-size: clamp(1.05rem, 2vw, 1.35rem);
  }
  .article-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: clamp(1.25rem, 3vw, 2.5rem);
    max-width: 82rem;
    margin: 0 auto;
  }
  .article-grid article {
    overflow: hidden;
    color: var(--cms-color-text, #071633);
    background: var(--cms-color-background, #ffffff);
    border: 1px solid
      color-mix(in srgb, var(--cms-color-primary, #003399) 10%, transparent);
    box-shadow: 0 1rem 3rem rgb(7 22 51 / 7%);
  }
  .article-grid .featured-article {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: minmax(0, 1.35fr) minmax(20rem, 0.9fr);
  }
  .article-card-image {
    display: block;
    min-height: 17rem;
    overflow: hidden;
    background: color-mix(
      in srgb,
      var(--cms-color-primary, #003399) 12%,
      transparent
    );
  }
  .article-card-image :global(picture),
  .article-card-image :global(img) {
    width: 100%;
    height: 100%;
  }
  .article-card-image :global(img) {
    object-fit: cover;
    transition: transform 300ms ease;
  }
  .article-card-image:hover :global(img) {
    transform: scale(1.025);
  }
  .article-card-copy {
    padding: clamp(1.4rem, 3vw, 2.5rem);
  }
  .article-card-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 1rem;
    margin: 0 0 1rem;
    color: color-mix(in srgb, var(--cms-color-text, #071633) 72%, transparent);
    font-size: 0.82rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .article-card-copy h2 {
    margin: 0 0 0.85rem;
    font-family: var(
      --font-heading,
      var(--cms-typography-heading-font, inherit)
    );
    font-size: clamp(1.55rem, 3vw, 2.55rem);
    line-height: 1.08;
    letter-spacing: -0.04em;
  }
  .article-card-copy h2 a {
    color: inherit;
    text-decoration: none;
  }
  .article-card-copy h2 a:hover {
    color: var(--cms-accent, var(--cms-color-primary, #3159a6));
  }
  .article-card-copy > p:not(.article-card-meta) {
    color: color-mix(in srgb, var(--cms-color-text, #071633) 72%, transparent);
  }
  .article-read-more {
    display: inline-block;
    margin-top: 0.75rem;
    font-weight: 800;
  }
  .news-pagination,
  .news-empty {
    max-width: 82rem;
    margin: 3rem auto 0;
  }
  @media (max-width: 760px) {
    .article-grid {
      grid-template-columns: 1fr;
    }
    .article-grid .featured-article {
      display: block;
      grid-column: auto;
    }
  }
</style>
