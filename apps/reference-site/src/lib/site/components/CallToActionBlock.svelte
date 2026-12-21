<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/kit-compat';
  import ResponsiveImage from '@carlinacms/sveltekit/components/ResponsiveImage.svelte';
  import {
    dataBlockImage,
    type DataBlockComponentProps
  } from '@carlinacms/sveltekit/content/data-block-rendering';
  import type { StructuredLinkValue } from '@carlinacms/core/editable-surfaces';

  type CallToActionValues = {
    heading: string;
    text?: string;
    image?: unknown;
    link?: StructuredLinkValue;
    tone?: 'accent' | 'quiet';
  };

  const {
    values,
    media,
    preview = false
  }: DataBlockComponentProps<CallToActionValues> = $props();

  const image = $derived(dataBlockImage(values.image, media));
  const href = $derived(values.link?.href ?? '');
  const linkHref = (target: string) =>
    target.startsWith('/') && !target.startsWith('//')
      ? cmsPath(target)
      : target;
</script>

<aside
  class={[
    'call-to-action',
    {
      'call-to-action-quiet': values.tone === 'quiet',
      'call-to-action-with-image': Boolean(image)
    }
  ]}
>
  <div class="call-to-action-copy">
    <h2>{values.heading}</h2>
    {#if values.text}<p>{values.text}</p>{/if}
    {#if href && values.link?.label}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- Editors may link outside the site; paths within it are resolved. -->
      <a href={linkHref(href)} tabindex={preview ? -1 : undefined}>
        {values.link.label}<span aria-hidden="true">→</span>
      </a>
    {/if}
  </div>
  {#if image}
    <ResponsiveImage
      src={image.src}
      source={image.source}
      alt={image.alt}
      width={800}
      height={600}
      sizes="(min-width: 760px) 18rem, 100vw"
      focalX={image.focalX}
      focalY={image.focalY}
      class="call-to-action-image"
    />
  {/if}
</aside>

<style>
  .call-to-action {
    display: grid;
    gap: 1.5rem;
    align-items: center;
    margin-block: 2.5rem;
    padding: clamp(1.4rem, 4vw, 2.4rem);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    /* The accent stays lime in both themes, so its ink is fixed too. */
    --call-to-action-ink: #102a2a;
    --call-to-action-on-ink: #fffdf6;
    color: var(--call-to-action-ink);
    background: var(--lime);
  }

  .call-to-action-quiet {
    --call-to-action-ink: var(--ink);
    --call-to-action-on-ink: var(--panel);
    background: var(--panel);
  }

  @media (min-width: 760px) {
    .call-to-action-with-image {
      grid-template-columns: minmax(0, 1fr) 18rem;
    }
  }

  .call-to-action h2 {
    margin: 0;
    font-size: clamp(1.5rem, 3vw, 2.1rem);
    letter-spacing: -0.035em;
    line-height: 1.1;
    color: inherit;
  }

  .call-to-action p {
    margin: 0.8rem 0 0;
    line-height: 1.55;
    color: inherit;
  }

  .call-to-action a {
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
    margin-top: 1.4rem;
    padding: 0.8rem 1.15rem;
    color: var(--call-to-action-on-ink);
    background: var(--call-to-action-ink);
    border-radius: 999px;
    font-weight: 700;
    text-decoration: none;
  }

  .call-to-action a span {
    transition: transform 160ms ease;
  }

  .call-to-action a:hover span {
    transform: translateX(0.2rem);
  }

  .call-to-action :global(.call-to-action-image) {
    width: 100%;
    aspect-ratio: 4 / 3;
    border-radius: calc(var(--radius) * 0.6);
    object-fit: cover;
  }
</style>
