<script lang="ts" generics="T extends EditableLinkValue">
  import type { Snippet } from 'svelte';
  import {
    editableAddress,
    editableEditor,
    editableScope,
    type EditableLinkValue
  } from './context';

  /**
   * A link the site renders with its own markup. Nothing renders publicly
   * without an address.
   */
  const {
    field,
    surface,
    value,
    children
  }: {
    /** A link surface field path. */
    field: string;
    surface?: string;
    value?: T | null;
    /** Receives the value and, in edit mode, the controls to place inside
     * the element that frames it. */
    children: Snippet<[T, Snippet | undefined]>;
  } = $props();

  const editor = editableEditor();
  const scope = editableScope();
  const address = $derived(
    editor ? editableAddress(field, surface, scope) : undefined
  );
</script>

{#if editor && address}<editor.controls.link
    {address}
    {value}
    {children}
  />{:else if value?.href}{@render children(value, undefined)}{/if}
