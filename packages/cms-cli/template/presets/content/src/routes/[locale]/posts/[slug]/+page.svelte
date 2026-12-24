<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/paths';
  import ContentRenderer from '@carlinacms/sveltekit/components/ContentRenderer.svelte';
  import ResponsiveImage from '@carlinacms/sveltekit/components/ResponsiveImage.svelte';
  import {
    isStructuredReferenceValue,
    referenceKey
  } from '@carlinacms/core/editable-surfaces';
  import SiteCollectionShell from '#lib/site/components/SiteCollectionShell.svelte';
  import { sitePostsCopy } from '#lib/site/collections.ts';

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
      <h1>{post.title}</h1>
      {#if post.values.summary}
        <p class="introduction">{post.values.summary}</p>
      {/if}
      <p class="post-details">
        <time datetime={post.firstPublishedAt}>
          {date(post.firstPublishedAt)}
        </time>
        {#each post.tags as tag (tag)}
          <a
            href={cmsPath(
              `/${data.locale}/posts?tag=${encodeURIComponent(tag)}`
            )}
          >
            {tag}
          </a>
        {/each}
      </p>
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
        <a href={cmsPath(readNext.href)}>{readNext.title}</a>
      </aside>
    {/if}
  </article>
</SiteCollectionShell>

<style>
  .post-details {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1.25rem;
    margin: 1.4rem 0 0;
    color: var(--cms-color-muted-text);
  }

  .post-cover {
    margin: 2.5rem 0 0;
  }

  .post-cover :global(img) {
    display: block;
    width: 100%;
    height: auto;
  }

  .post-read-next {
    display: grid;
    gap: 0.25rem;
    padding-top: 1.5rem;
    border-top: 1px solid var(--cms-color-border);
  }
</style>
