<script lang="ts">
  /* eslint-disable prefer-const -- Mixed reactive props include writable $bindable state; reviewed in docs/static-debt-exceptions.md. */
  let {
    name,
    label,
    value = $bindable(0),
    minimum = 0,
    maximum,
    decrementLabel,
    incrementLabel,
    errorId
  }: {
    name: string;
    label: string;
    value?: number;
    minimum?: number;
    maximum: number;
    decrementLabel: string;
    incrementLabel: string;
    errorId?: string;
  } = $props();
  /* eslint-enable prefer-const */

  function step(delta: number): void {
    value = Math.min(maximum, Math.max(minimum, Number(value || 0) + delta));
  }
</script>

<label class="booking-quantity-control">
  <span>{label}</span>
  <span class="booking-quantity-input">
    <button
      type="button"
      aria-label={decrementLabel}
      disabled={value <= minimum}
      onclick={() => step(-1)}
    >
      −
    </button>
    <input
      type="number"
      {name}
      min={minimum}
      max={maximum}
      step="1"
      bind:value
      required
      aria-describedby={errorId}
      aria-invalid={errorId ? 'true' : undefined}
    />
    <button
      type="button"
      aria-label={incrementLabel}
      disabled={value >= maximum}
      onclick={() => step(1)}
    >
      +
    </button>
  </span>
</label>

<style>
  .booking-quantity-control {
    display: grid;
    gap: 0.5rem;
    color: var(--booking-quantity-text, var(--cms-color-text, CanvasText));
  }
  .booking-quantity-control > span:first-child {
    color: color-mix(in srgb, currentColor 68%, transparent);
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .booking-quantity-input {
    display: grid;
    grid-template-columns: 2.75rem minmax(3rem, 1fr) 2.75rem;
    min-height: 3.25rem;
    overflow: hidden;
    border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
    border-radius: 0.25rem;
    background: var(
      --booking-quantity-surface,
      var(--cms-color-surface, Canvas)
    );
  }
  button,
  input {
    box-sizing: border-box;
    min-width: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
  }
  button {
    cursor: pointer;
    font-size: 1.2rem;
  }
  button:disabled {
    cursor: default;
    opacity: 0.35;
  }
  input {
    width: 100%;
    border-right: 1px solid color-mix(in srgb, currentColor 16%, transparent);
    border-left: 1px solid color-mix(in srgb, currentColor 16%, transparent);
    text-align: center;
    font-variant-numeric: tabular-nums;
    appearance: textfield;
  }
  input::-webkit-inner-spin-button,
  input::-webkit-outer-spin-button {
    margin: 0;
    appearance: none;
  }
  button:focus-visible,
  input:focus-visible {
    position: relative;
    z-index: 1;
    outline: 3px solid var(--cms-color-focus, Highlight);
    outline-offset: -3px;
  }
</style>
