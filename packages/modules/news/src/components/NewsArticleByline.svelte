<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/paths';
  import type { NewsArticlePage } from '../seo';
  import type { NewsLocaleMessages } from '../messages';

  const {
    page,
    locale,
    messages
  }: {
    page: NewsArticlePage;
    locale: string;
    messages: NewsLocaleMessages;
  } = $props();

  const publishedAt = $derived(
    page.firstPublishedAt ?? page.publishedAt ?? page.updatedAt
  );
</script>

<div class="article-byline">
  <p class="article-publication">
    <time datetime={publishedAt}>
      {new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(
        new Date(publishedAt)
      )}
    </time>
    {#if page.authorName}
      <span> {messages.byAuthor.replace('{name}', page.authorName)}</span>
    {/if}
  </p>
  {#if page.author && (page.author.image || page.author.biographyHtml)}
    <aside class="article-author" aria-label={page.author.displayName}>
      {#if page.author.image}
        <figure>
          <img
            src={page.author.image}
            alt={page.author.alt ?? ''}
            width={page.author.imageWidth ?? 160}
            height={page.author.imageHeight ?? 160}
            loading="lazy"
          />
          {#if page.author.credit}<figcaption>
              {page.author.credit}
            </figcaption>{/if}
        </figure>
      {/if}
      <div>
        {#if page.author.url}
          <h2>
            <!-- eslint-disable svelte/no-navigation-without-resolve -- Internal destinations use cmsPath(); external and fragment destinations are preserved. -->
            <a
              href={page.author.url.startsWith('/') &&
              !page.author.url.startsWith('//')
                ? cmsPath(page.author.url as `/${string}`)
                : page.author.url}
            >
              {page.author.displayName}
            </a>
            <!-- eslint-enable svelte/no-navigation-without-resolve -->
          </h2>
        {:else}
          <h2>{page.author.displayName}</h2>
        {/if}
        {#if page.author.biographyHtml}
          <div class="article-author-biography">
            <!-- eslint-disable-next-line svelte/no-at-html-tags -- Author biography HTML follows the sanitized News or person-provider contract. -->
            {@html page.author.biographyHtml}
          </div>
        {/if}
      </div>
    </aside>
  {/if}
</div>

<style>
  .article-byline {
    margin: 0 0 2.25rem;
    padding-bottom: 1rem;
    border-bottom: 1px solid
      color-mix(in srgb, var(--cms-color-primary, #003399) 14%, transparent);
  }
  .article-publication {
    margin: 0;
    color: color-mix(in srgb, var(--cms-color-text, #071633) 72%, transparent);
    font-size: 0.9rem;
    font-weight: 700;
    letter-spacing: 0.035em;
  }
  .article-author {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 1rem;
    align-items: center;
    margin-top: 1.25rem;
  }
  .article-author figure {
    width: 5.5rem;
    margin: 0;
  }
  .article-author img {
    display: block;
    width: 5.5rem;
    height: 5.5rem;
    object-fit: cover;
    border-radius: 50%;
  }
  .article-author figcaption {
    margin-top: 0.25rem;
    font-size: 0.65rem;
  }
  .article-author h2 {
    margin: 0 0 0.3rem;
    font-size: 1.05rem;
  }
  .article-author-biography :global(p) {
    margin: 0.25rem 0 0;
    font-size: 0.9rem;
    line-height: 1.55;
  }
</style>
