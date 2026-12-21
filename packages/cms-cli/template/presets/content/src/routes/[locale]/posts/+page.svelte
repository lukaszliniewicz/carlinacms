<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/kit-compat';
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
            {#if cover?.source}
              <ResponsiveImage
                src={`/media/${cover.mediaId}`}
                source={cover.source}
                alt={cover.alt ?? ''}
                width={640}
                height={400}
                sizes="(min-width: 960px) 20rem, 100vw"
              />
            {/if}
            <div>
              <time datetime={post.firstPublishedAt}>
                {date(post.firstPublishedAt)}
              </time>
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
  .collection-heading h1 {
    margin: 0 0 0.5rem;
  }

  .post-list {
    display: grid;
    gap: 1.5rem;
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .post-list article {
    display: grid;
    gap: 1rem;
    grid-template-columns: minmax(0, 20rem) minmax(0, 1fr);
  }

  .post-list :global(img) {
    border-radius: 0.5rem;
    display: block;
    height: auto;
    max-width: 100%;
  }

  .post-list time {
    color: var(--cms-color-muted-text, #52605b);
    font-size: 0.9rem;
  }

  .post-list h2 {
    margin: 0.25rem 0 0.5rem;
  }

  .post-tag {
    font-weight: 600;
  }

  .post-pages {
    display: flex;
    gap: 0.75rem;
  }

  .post-pages a[aria-current='page'] {
    font-weight: 700;
    text-decoration: none;
  }

  @media (max-width: 40rem) {
    .post-list article {
      grid-template-columns: 1fr;
    }
  }
</style>
