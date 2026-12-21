<script lang="ts">
  import { resolve } from '$app/paths';
  import ResponsiveImage from '@carlinacms/sveltekit/components/ResponsiveImage.svelte';
  import SiteCollectionShell from '$lib/site/components/SiteCollectionShell.svelte';

  const { data } = $props();

  const date = (value: string) =>
    new Intl.DateTimeFormat(data.locale, { dateStyle: 'long' }).format(
      new Date(value)
    );
  const pages = $derived(Math.ceil(data.posts.total / data.posts.pageSize));
  const pageHref = (page: number) =>
    resolve(
      `/${data.locale}/posts?${new URLSearchParams({
        ...(data.tag ? { tag: data.tag } : {}),
        ...(page > 1 ? { page: String(page) } : {})
      })}` as `/${string}`
    );
</script>

<SiteCollectionShell {data} seo={data.seo}>
  <header class="collection-heading">
    <h1>{data.title}</h1>
    {#if data.tag}
      <p>
        {data.copy.tagged} <span class="post-tag">{data.tag}</span>
        <a href={resolve(`/${data.locale}/posts` as `/${string}`)}>
          {data.copy.allPosts}
        </a>
      </p>
    {/if}
  </header>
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
              <a href={resolve(post.href as `/${string}`)}>{post.title}</a>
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
</SiteCollectionShell>
