<script lang="ts">
  import { onMount, untrack } from 'svelte';

  const {
    expiresAt,
    serverNow,
    remainingLabel,
    expiredLabel,
    formatRemaining
  }: {
    expiresAt: string;
    /** Canonical server instant captured with the review projection. */
    serverNow: string;
    remainingLabel: string;
    expiredLabel: string;
    formatRemaining: (minutes: number) => string;
  } = $props();

  const deadline = untrack(() => Date.parse(expiresAt));
  const initialNow = untrack(() => Date.parse(serverNow));
  let remaining = $state(Math.max(0, deadline - initialNow));
  const minutes = $derived(Math.floor(remaining / 60_000));
  const seconds = $derived(Math.floor((remaining % 60_000) / 1_000));
  const announcedMinutes = $derived(Math.ceil(remaining / 60_000));

  onMount(() => {
    const update = () => {
      remaining = Math.max(0, deadline - Date.now());
    };
    update();
    const interval = window.setInterval(update, 1_000);
    return () => window.clearInterval(interval);
  });
</script>

<div class="booking-offer-countdown" class:expired={remaining === 0}>
  {#if remaining === 0}
    <strong role="status">{expiredLabel}</strong>
  {:else}
    <span>{remainingLabel}</span>
    <strong aria-hidden="true"
      >{String(minutes).padStart(2, '0')}:{String(seconds).padStart(
        2,
        '0'
      )}</strong
    >
    <span class="visually-hidden" aria-live="polite"
      >{formatRemaining(announcedMinutes)}</span
    >
  {/if}
</div>

<style>
  .booking-offer-countdown {
    display: inline-flex;
    align-items: baseline;
    gap: 0.65rem;
    color: var(--booking-countdown-text, var(--cms-color-text, CanvasText));
  }
  .booking-offer-countdown > span:first-child {
    color: color-mix(in srgb, currentColor 64%, transparent);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  strong {
    font-size: 1.05rem;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.08em;
  }
  .expired {
    color: var(--cms-color-danger, #b42318);
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
</style>
