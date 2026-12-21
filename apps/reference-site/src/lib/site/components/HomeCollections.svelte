<script lang="ts">
  import { resolve } from '$app/paths';
  import ResponsiveImage from '@carlinacms/sveltekit/components/ResponsiveImage.svelte';
  import { northstarPostsCopy } from '../collections';

  /** A published record as the collection loaders return it. */
  interface PublicRecord {
    id: string;
    href: string | null;
    title: string;
    values: Record<string, unknown>;
    firstPublishedAt: string;
  }

  const {
    locale,
    collections
  }: {
    locale: string;
    collections: {
      posts: PublicRecord[];
      testimonials: PublicRecord[];
      faqs: PublicRecord[];
    };
  } = $props();

  const copy = $derived(northstarPostsCopy(locale));
  const headings = $derived(
    locale === 'de'
      ? { posts: 'Neues', testimonials: 'Stimmen', faqs: 'Häufige Fragen' }
      : { posts: 'Latest', testimonials: 'What people say', faqs: 'Questions' }
  );
  const date = (value: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
      new Date(value)
    );
</script>

{#if collections.posts.length}
  <section class="home-collection" aria-labelledby="home-posts">
    <h2 id="home-posts">{headings.posts}</h2>
    <ul class="home-posts">
      {#each collections.posts as post (post.id)}
        <li>
          <time datetime={post.firstPublishedAt}>
            {date(post.firstPublishedAt)}
          </time>
          <a href={resolve(post.href as `/${string}`)}>{post.title}</a>
          {#if post.values.summary}<p>{post.values.summary}</p>{/if}
        </li>
      {/each}
    </ul>
    <a href={resolve(`/${locale}/posts` as `/${string}`)}>{copy.allPosts}</a>
  </section>
{/if}

{#if collections.testimonials.length}
  <section class="home-collection" aria-labelledby="home-testimonials">
    <h2 id="home-testimonials">{headings.testimonials}</h2>
    <div class="home-testimonials">
      {#each collections.testimonials as item (item.id)}
        {const photo = $derived(item.values.photo as any)}
        <figure>
          <blockquote><p>{item.values.quote}</p></blockquote>
          <figcaption>
            {#if photo?.source}
              <ResponsiveImage
                src={`/media/${photo.mediaId}`}
                source={photo.source}
                alt={photo.alt ?? ''}
                width={96}
                height={96}
                sizes="3rem"
              />
            {/if}
            <span>
              <strong>{item.values.name}</strong>{#if item.values.role}<br
                />{item.values.role}{/if}
            </span>
          </figcaption>
        </figure>
      {/each}
    </div>
  </section>
{/if}

{#if collections.faqs.length}
  <section class="home-collection" aria-labelledby="home-faqs">
    <h2 id="home-faqs">{headings.faqs}</h2>
    {#each collections.faqs as item (item.id)}
      <details class="home-faq">
        <summary>{item.values.question}</summary>
        <p>{item.values.answer}</p>
      </details>
    {/each}
  </section>
{/if}
