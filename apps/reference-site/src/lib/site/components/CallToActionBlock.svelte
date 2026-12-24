<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/paths';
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
        {values.link.label}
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
    padding: clamp(1.4rem, 4vw, 2.25rem);
    color: var(--cms-color-accent-contrast);
    background: var(--cms-color-accent);
  }

  .call-to-action-quiet {
    color: var(--cms-color-text);
    background: var(--cms-color-surface);
  }

  @media (min-width: 48rem) {
    .call-to-action-with-image {
      grid-template-columns: minmax(0, 1fr) 18rem;
    }
  }

  .call-to-action h2 {
    margin: 0;
  }

  .call-to-action p {
    margin: 0.6rem 0 0;
  }

  .call-to-action a {
    display: inline-block;
    margin-top: 1rem;
    color: inherit;
    font-weight: 700;
  }

  .call-to-action :global(.call-to-action-image) {
    width: 100%;
    aspect-ratio: 4 / 3;
    object-fit: cover;
  }
</style>
