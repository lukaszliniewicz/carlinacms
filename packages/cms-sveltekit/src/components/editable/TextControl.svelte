<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import { onMount, untrack } from 'svelte';
  import { useInterfaceFormat } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import type { EditableAddress } from './context';
  import { insideFieldPanel, useEditDraft } from './edit-draft.svelte';
  import FieldIssues from './FieldIssues.svelte';

  const {
    address,
    value,
    placeholder
  }: {
    address: EditableAddress;
    value: string;
    placeholder?: string;
  } = $props();

  const draft = useEditDraft();
  const format = useInterfaceFormat();
  const field = $derived.by(() => {
    const resolved = draft.resolve(address);
    return resolved?.kind === 'page' || resolved?.kind === 'surface'
      ? resolved
      : undefined;
  });
  // A field of another kind is left for the field panel.
  const fits = $derived(
    field?.kind === 'page'
      ? field.field === 'heading' ||
          field.field === 'introduction' ||
          field.field === 'eyebrow'
      : field?.definition.kind === 'text'
  );
  const editable = $derived(Boolean(field?.writable && fits));
  const multiline = $derived(
    field?.kind === 'page'
      ? field.field === 'introduction'
      : field?.definition.kind === 'text' && Boolean(field.definition.multiline)
  );
  const maxLength = $derived(
    field?.kind === 'surface' && field.definition.kind === 'text'
      ? field.definition.maxLength
      : undefined
  );
  const current = $derived.by(() => {
    if (!field) return value;
    const stored = draft.read(field);
    return typeof stored === 'string' ? stored : value;
  });
  const issues = $derived(field ? draft.issues(field) : []);
  const uid = $props.id();
  const issueId = `${uid}-issues`;
  const counterId = `${uid}-count`;

  // The element owns its text while an editor types; Svelte writes it only
  // when the draft changes from elsewhere, such as the field panel.
  const initial = untrack(() => current);
  let element = $state<HTMLElement>();
  let focused = $state(false);
  // The server's HTML is not editable: text typed before the page hydrates
  // would be lost when Svelte takes the element over.
  let hydrated = $state(false);
  onMount(() => {
    hydrated = true;
  });
  const live = $derived(hydrated && !draft.previewing);
  let length = $state(untrack(() => current.length));

  const listed = !insideFieldPanel();
  $effect(() => {
    if (!field || !fits || !listed) return;
    return draft.place(field.key);
  });

  /** The text as typed: line breaks become newlines, markup is ignored. */
  const typedText = (node: Node): string => {
    let text = '';
    node.childNodes.forEach((child, index) => {
      if (child.nodeType === Node.TEXT_NODE) text += child.nodeValue ?? '';
      else if (child.nodeName === 'BR') text += '\n';
      else {
        if (index > 0 && /^(DIV|P)$/.test(child.nodeName)) text += '\n';
        text += typedText(child);
      }
    });
    return text;
  };
  const normalise = (text: string) => {
    const withoutTrailingBreak = text.replace(/\n$/, '');
    return multiline
      ? withoutTrailingBreak
      : withoutTrailingBreak.replace(/\s*\n\s*/g, ' ');
  };

  $effect(() => {
    const next = current;
    if (!element) return;
    if (normalise(typedText(element)) !== next)
      // eslint-disable-next-line svelte/no-dom-manipulating -- Svelte renders the text once and never again; after that the person typing and this sync are its only writers.
      element.textContent = next;
    length = next.length;
  });

  // Browsers without plain-text editing get rich editing, with pasting
  // reduced to text. The action owns the attribute, so a later change never
  // asks such a browser for the value it does not know.
  const editingMode = () => {
    const probe = document.createElement('span');
    try {
      probe.contentEditable = 'plaintext-only';
      return probe.contentEditable === 'plaintext-only'
        ? 'plaintext-only'
        : 'true';
    } catch {
      return 'true';
    }
  };
  const plainTextEditing = (node: HTMLElement, on: boolean) => {
    const mode = editingMode();
    const apply = (editable: boolean) =>
      node.setAttribute('contenteditable', editable ? mode : 'false');
    apply(on);
    const paste = (event: ClipboardEvent) => {
      if (mode === 'plaintext-only') return;
      event.preventDefault();
      document.execCommand(
        'insertText',
        false,
        event.clipboardData?.getData('text/plain') ?? ''
      );
    };
    node.addEventListener('paste', paste);
    return {
      update: apply,
      destroy: () => node.removeEventListener('paste', paste)
    };
  };

  const input = () => {
    if (!element || !field) return;
    const text = normalise(typedText(element));
    length = text.length;
    draft.write(field, text);
  };
  const keydown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !multiline) {
      event.preventDefault();
      element?.blur();
    }
  };
</script>

{#if field && editable}<span
    class={['cms-edit-text', { 'cms-edit-invalid': issues.length > 0 }]}
    data-editor-field={field.anchor}
    lang={format.language}
  >
    <span
      bind:this={element}
      {@attach fromAction(plainTextEditing, () => live)}
      class={['cms-edit-text-value', { 'cms-edit-text-multiline': multiline }]}
      contenteditable="false"
      role="textbox"
      tabindex={live ? 0 : -1}
      aria-readonly={live ? undefined : 'true'}
      spellcheck="true"
      aria-label={field.label}
      aria-multiline={multiline}
      aria-invalid={issues.length ? 'true' : undefined}
      aria-describedby={[
        issues.length ? issueId : '',
        focused && maxLength ? counterId : ''
      ]
        .filter(Boolean)
        .join(' ') || undefined}
      data-empty={current.length === 0 ? 'true' : undefined}
      data-placeholder={placeholder ?? field.label}
      onfocus={() => (focused = true)}
      onblur={() => (focused = false)}
      oninput={input}
      onkeydown={keydown}
    >
      {initial}
    </span>{#if focused && maxLength}<span
        data-cms-ui
        class={[
          'cms-edit-counter',
          { 'cms-edit-counter-over': length > maxLength }
        ]}
        id={counterId}
        aria-live="polite"
      >
        {length} / {maxLength}
      </span>{/if}<FieldIssues id={issueId} {issues} />
  </span>{:else}{value}{/if}
