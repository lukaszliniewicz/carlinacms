<script lang="ts">
  import { resolve } from '$app/paths';
  import ContentRenderer from '@carlinacms/sveltekit/components/ContentRenderer.svelte';
  import ResponsiveImage from '@carlinacms/sveltekit/components/ResponsiveImage.svelte';
  import {
    isStructuredReferenceValue,
    referenceKey
  } from '@carlinacms/core/editable-surfaces';
  import SiteCollectionShell from '$lib/site/components/SiteCollectionShell.svelte';
  import { sitePostsCopy } from '$lib/site/collections';

  const { data } = $props();

  const post = $derived(data.post.record);
  const cover = $derived(post.values.cover as any);
  const copy = $derived(sitePostsCopy(data.locale));
  // An unpublished or removed target resolves to null and shows nothing.
  const readNext = $derived.by(() => {
    const value = post.values['read-next'];
    return isStructuredReferenceValue(value)
      ? post.references[referenceKey(value)]
      : undefined;
  });
  const date = (value: string) =>
    new Intl.DateTimeFormat(data.locale, { dateStyle: 'long' }).format(
      new Date(value)
    );
</script>

<SiteCollectionShell {data} seo={data.post.seo}>
  <article class="post">
    <header class="collection-heading">
      <time datetime={post.firstPublishedAt}>
        {date(post.firstPublishedAt)}
      </time>
      <h1>{post.title}</h1>
      {#if post.values.summary}<p class="post-summary">
          {post.values.summary}
        </p>{/if}
      {#if post.tags.length}
        <p class="post-tags">
          {#each post.tags as tag (tag)}
            <a
              class="post-tag"
              href={resolve(
                `/${data.locale}/posts?tag=${encodeURIComponent(tag)}` as `/${string}`
              )}
            >
              {tag}
            </a>
          {/each}
        </p>
      {/if}
    </header>
    {#if cover?.source}
      <figure class="post-cover">
        <ResponsiveImage
          src={`/media/${cover.mediaId}`}
          source={cover.source}
          alt={cover.alt ?? ''}
          width={1600}
          height={900}
          sizes="(min-width: 960px) 60rem, 100vw"
          loading="eager"
        />
      </figure>
    {/if}
    <div class="body-copy">
      <ContentRenderer html={String(post.values.body ?? '')} />
    </div>
    {#if readNext?.href}
      <aside class="post-read-next">
        <span>{copy.readNext}</span>
        <a href={resolve(readNext.href as `/${string}`)}>{readNext.title}</a>
      </aside>
    {/if}
  </article>
</SiteCollectionShell>

<style>
  .collection-heading h1 {
    margin: 0.25rem 0 0.75rem;
  }

  .collection-heading time {
    color: var(--cms-color-muted-text, #52605b);
    font-size: 0.9rem;
  }

  .post-summary {
    font-size: 1.15rem;
  }

  .post-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .post-tag {
    font-weight: 600;
  }

  .post-cover :global(img) {
    border-radius: 0.5rem;
    height: auto;
    width: 100%;
  }

  .post-read-next {
    border-top: 1px solid var(--cms-color-border, #d7ddd9);
    display: grid;
    gap: 0.25rem;
    margin-top: 2rem;
    padding-top: 1rem;
  }
</style>
