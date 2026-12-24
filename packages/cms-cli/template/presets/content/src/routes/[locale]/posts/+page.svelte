<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/paths';
  import ResponsiveImage from '@carlinacms/sveltekit/components/ResponsiveImage.svelte';
  import SiteCollectionShell from '#lib/site/components/SiteCollectionShell.svelte';

  const { data } = $props();

  const date = (value: string) =>
    new Intl.DateTimeFormat(data.locale, { dateStyle: 'long' }).format(
      new Date(value)
    );
  const pages = $derived(Math.ceil(data.posts.total / data.posts.pageSize));
  const pageHref = (page: number) =>
    cmsPath(
      `/${data.locale}/posts?${new URLSearchParams({
        ...(data.tag ? { tag: data.tag } : {}),
        ...(page > 1 ? { page: String(page) } : {})
      })}`
    );
</script>

<SiteCollectionShell {data} seo={data.seo}>
  <header class="collection-heading">
    <h1>{data.title}</h1>
    {#if data.tag}
      <p>
        {data.copy.tagged} <span class="post-tag">{data.tag}</span>
        <a href={cmsPath(`/${data.locale}/posts`)}>
          {data.copy.allPosts}
        </a>
      </p>
    {/if}
  </header>
  {#if data.posts.items.length === 0}
    <p>{data.copy.empty}</p>
  {:else}
    <ol class="post-list">
      {#each data.posts.items as post (post.id)}
        {const cover = $derived(post.values.cover as any)}
        <li>
          <article>
            <div class="post-date">
              <time datetime={post.firstPublishedAt}>
                {date(post.firstPublishedAt)}
              </time>
              {#if cover?.source}
                <ResponsiveImage
                  src={`/media/${cover.mediaId}`}
                  source={cover.source}
                  alt={cover.alt ?? ''}
                  width={640}
                  height={400}
                  sizes="(min-width: 832px) 20rem, 100vw"
                />
              {/if}
            </div>
            <div>
              <h2>
                {#if post.href}
                  <a href={cmsPath(post.href)}>{post.title}</a>
                {:else}
                  {post.title}
                {/if}
              </h2>
              {#if post.values.summary}<p>{post.values.summary}</p>{/if}
            </div>
          </article>
        </li>
      {/each}
    </ol>
    {#if pages > 1}
      <nav class="post-pages" aria-label={data.copy.pages}>
        {#each Array.from({ length: pages }, (_, index) => index + 1) as page (page)}
          <a
            href={pageHref(page)}
            aria-current={page === data.posts.page ? 'page' : undefined}
          >
            {page}
          </a>
        {/each}
      </nav>
    {/if}
  {/if}
</SiteCollectionShell>

<style>
  .collection-heading p {
    margin: 0.75rem 0 0;
  }

  .post-list {
    display: grid;
    gap: 2.25rem;
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .post-list article,
  .post-date {
    display: grid;
    align-content: start;
    gap: 0.75rem;
  }

  .post-list :global(img) {
    display: block;
    width: 100%;
    height: auto;
  }

  .post-list time {
    color: var(--cms-color-muted-text);
  }

  .post-list h2 + p {
    max-width: 45rem;
    margin: 0.4rem 0 0;
  }

  .post-tag {
    font-weight: 600;
  }

  .post-pages {
    display: flex;
    gap: 0.75rem;
  }

  .post-pages a[aria-current='page'] {
    color: inherit;
    font-weight: 700;
    text-decoration: none;
  }

  @media (min-width: 52rem) {
    .post-list article {
      grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
      column-gap: 3rem;
    }
  }
</style>
