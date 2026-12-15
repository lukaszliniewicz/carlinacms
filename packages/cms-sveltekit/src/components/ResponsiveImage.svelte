<script lang="ts">
  import type {
    ResponsiveImageCandidate,
    ResponsiveImageSource
  } from '@carlinacms/core/media-derivatives';

  const {
    src,
    source,
    alt,
    width,
    height,
    sizes = '100vw',
    loading = 'lazy',
    fetchpriority = 'auto',
    class: className = '',
    focalX = 50,
    focalY = 50
  }: {
    src: string;
    source?: ResponsiveImageSource;
    alt: string;
    width?: number;
    height?: number;
    sizes?: string;
    loading?: 'lazy' | 'eager';
    fetchpriority?: 'high' | 'low' | 'auto';
    class?: string;
    focalX?: number;
    focalY?: number;
  } = $props();

  const original = $derived(source?.original);
  const originalSrc = $derived(original?.src ?? src);
  const intrinsicWidth = $derived(original?.width ?? width);
  const intrinsicHeight = $derived(original?.height ?? height);
  // The projection contract owns candidate order. Sorting a copy here makes
  // malformed or hand-built projections deterministic without mutating them.
  const projectedSources = $derived.by(
    () =>
      source?.sources
        .map((formatSource) => ({
          mimeType: formatSource.mimeType,
          candidates: [...formatSource.candidates].sort(
            (first, second) => first.width - second.width
          )
        }))
        .filter((formatSource) => formatSource.candidates.length > 0) ?? []
  );
  const srcset = (candidates: readonly ResponsiveImageCandidate[]) =>
    candidates
      .map((candidate) => `${candidate.src} ${candidate.width}w`)
      .join(', ');
  let responsiveSourceFailed = $state(false);
  const useOriginal = $derived(responsiveSourceFailed);
  const fallBackToOriginal = () => {
    if (!useOriginal && projectedSources.length) responsiveSourceFailed = true;
  };

  $effect(() => {
    // A new projection represents a new browser resource. Do not leave a
    // previous candidate failure suppressing its sources forever.
    void originalSrc;
    void projectedSources;
    responsiveSourceFailed = false;
  });
</script>

<picture class={className}>
  {#if projectedSources.length && !useOriginal}
    {#each projectedSources as formatSource (formatSource.mimeType)}
      <source
        type={formatSource.mimeType}
        srcset={srcset(formatSource.candidates)}
        {sizes}
      />
    {/each}
  {/if}
  <img
    src={originalSrc}
    {alt}
    width={intrinsicWidth}
    height={intrinsicHeight}
    {loading}
    {fetchpriority}
    decoding="async"
    style:object-position={`${focalX}% ${focalY}%`}
    onerror={fallBackToOriginal}
  />
</picture>
