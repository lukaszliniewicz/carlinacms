<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { LinkScheme } from '@carlinacms/core/editable-surfaces';
  import {
    linkAddressProblem,
    normaliseLinkAddress
  } from '@carlinacms/sveltekit/editor/link-address';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import { useInterfaceText } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import EditorDialog from './EditorDialog.svelte';
  import { linkDialogText } from './link-dialog.text';

  const t = useInterfaceText(linkDialogText);
  const tc = useInterfaceText(commonText);

  type LinkValue = { href: string; label?: string };
  type LinkTarget = { id: string; title: string; href: string };

  const {
    title,
    value,
    text = 'optional',
    locale,
    allowedSchemes,
    issues = [],
    onsave,
    onremove,
    onclose
  }: {
    title: string;
    /** The link being edited; a new link has none. */
    value?: LinkValue;
    /** Whether the dialog asks for the link's text. */
    text?: 'required' | 'optional' | 'hidden';
    /** The language whose published pages the picker offers. */
    locale: string;
    allowedSchemes?: readonly LinkScheme[];
    issues?: readonly string[];
    onsave: (link: LinkValue) => void;
    /** Offered only for an existing link. */
    onremove?: () => void;
    onclose: () => void;
  } = $props();

  const uid = $props.id();
  const pagesAllowed = untrack(
    () => !allowedSchemes?.length || allowedSchemes.includes('internal')
  );
  const addressAllowed = untrack(
    () =>
      !allowedSchemes?.length ||
      allowedSchemes.some((scheme) => scheme !== 'internal')
  );
  const initialHref = untrack(() => value?.href ?? '');

  // The dialog edits a copy; the link changes only when it is saved.
  let label = $state(untrack(() => value?.label ?? ''));
  let address = $state(initialHref);
  let pageHref = $state('');
  let mode = $state<'page' | 'address'>(
    pagesAllowed && (!initialHref || initialHref.startsWith('/'))
      ? 'page'
      : 'address'
  );
  let chosen = false;
  let pages = $state<LinkTarget[]>();
  let loadProblem = $state('');
  let attempted = $state(false);
  let labelInput = $state<HTMLInputElement>();
  let pageSelect = $state<HTMLSelectElement>();
  let pageRadio = $state<HTMLInputElement>();
  let addressInput = $state<HTMLInputElement>();

  onMount(() => {
    if (!pagesAllowed) return;
    const controller = new AbortController();
    fetch(`/api/admin/link-targets?locale=${encodeURIComponent(locale)}`, {
      signal: controller.signal
    })
      .then(async (response) => {
        // An ended session answers with the sign-in page, not JSON.
        if (!response.headers.get('content-type')?.includes('json'))
          throw new Error(t('pagesLoadSignIn'));
        const data = await response.json();
        if (!response.ok) throw new Error(data.message ?? t('pagesLoadFailed'));
        return data.pages as LinkTarget[];
      })
      .then((loaded) => {
        let offered = loaded;
        const match = loaded.find((page) => page.href === initialHref);
        if (match) pageHref = match.href;
        else if (initialHref.startsWith('/') && !addressAllowed) {
          // A field that takes pages only keeps a link it cannot list.
          offered = [
            {
              id: '',
              title: t('currentLink', { href: initialHref }),
              href: initialHref
            },
            ...loaded
          ];
          pageHref = initialHref;
        }
        // An existing address that is not a published page stays editable
        // as an address; a new link with no pages to offer starts there too.
        else if (!chosen && addressAllowed && (initialHref || !loaded.length))
          mode = 'address';
        pages = offered;
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        loadProblem =
          error instanceof Error ? error.message : t('pagesLoadFailed');
        if (!chosen && addressAllowed) mode = 'address';
      });
    return () => controller.abort();
  });

  const href = $derived(
    mode === 'page' ? pageHref : normaliseLinkAddress(address)
  );
  const destinationProblem = $derived(
    mode === 'page'
      ? pageHref
        ? undefined
        : t('choosePageMessage')
      : linkAddressProblem(href, allowedSchemes)
  );
  const labelProblem = $derived(
    text === 'required' && !label.trim() ? t('linkTextRequired') : undefined
  );
  const choose = (next: 'page' | 'address') => {
    chosen = true;
    mode = next;
  };

  const save = (event: SubmitEvent) => {
    event.preventDefault();
    attempted = true;
    if (labelProblem) return labelInput?.focus();
    if (destinationProblem)
      return (
        mode === 'page' ? (pageSelect ?? pageRadio) : addressInput
      )?.focus();
    onsave({
      href,
      ...(text !== 'hidden' && label.trim() ? { label: label.trim() } : {})
    });
    onclose();
  };
</script>

<EditorDialog {title} closeLabel={tc('close')} size="medium" {onclose}>
  <form class="link-dialog" novalidate onsubmit={save}>
    {#if issues.length}
      <p class="link-dialog-issues" role="alert">
        {#each issues as issue, index (index)}<span>{issue}</span>{/each}
      </p>
    {/if}
    {#if text !== 'hidden'}
      <div class="field">
        <label for={`${uid}-text`}>
          {t('linkText')}{#if text === 'optional'}<span
              class="link-dialog-optional"
            >
              {t('optional')}
            </span>{/if}
        </label>
        <input
          id={`${uid}-text`}
          bind:this={labelInput}
          bind:value={label}
          aria-invalid={attempted && labelProblem ? 'true' : undefined}
          aria-describedby={attempted && labelProblem
            ? `${uid}-text-problem`
            : undefined}
        />
        {#if attempted && labelProblem}<p
            id={`${uid}-text-problem`}
            class="link-dialog-problem"
            role="alert"
          >
            {labelProblem}
          </p>{/if}
      </div>
    {/if}
    <fieldset class="link-dialog-destination">
      <legend>{t('goesTo')}</legend>
      {#if pagesAllowed}
        <label class="link-dialog-choice">
          <input
            bind:this={pageRadio}
            type="radio"
            name={`${uid}-mode`}
            value="page"
            checked={mode === 'page'}
            onchange={() => choose('page')}
          />{t('pageOnSite')}
        </label>
        {#if mode === 'page'}
          <div class="link-dialog-option">
            {#if pages?.length}
              <select
                id={`${uid}-page`}
                bind:this={pageSelect}
                bind:value={pageHref}
                aria-label={t('pageLabel')}
                aria-invalid={attempted && destinationProblem
                  ? 'true'
                  : undefined}
                aria-describedby={attempted && destinationProblem
                  ? `${uid}-destination-problem`
                  : undefined}
              >
                <option value="" disabled>{t('choosePage')}</option>
                {#each pages as page (page.href)}<option value={page.href}>
                    {page.title}
                  </option>{/each}
              </select>
              {#if pageHref}<p class="link-dialog-hint">{pageHref}</p>{/if}
            {:else if pages}
              <p class="link-dialog-hint">
                {t('noPagesPublished')}
              </p>
            {:else if loadProblem}
              <p class="link-dialog-hint">{loadProblem}</p>
            {:else}
              <p class="link-dialog-hint">{t('loadingPages')}</p>
            {/if}
          </div>
        {/if}
      {/if}
      {#if addressAllowed}
        <label class="link-dialog-choice">
          <input
            type="radio"
            name={`${uid}-mode`}
            value="address"
            checked={mode === 'address'}
            onchange={() => choose('address')}
          />{t('addressChoice')}
        </label>
        {#if mode === 'address'}
          <div class="link-dialog-option">
            <input
              id={`${uid}-address`}
              bind:this={addressInput}
              bind:value={address}
              aria-label={t('addressLabel')}
              inputmode="url"
              autocomplete="off"
              spellcheck="false"
              placeholder={t('addressExample')}
              aria-invalid={attempted && destinationProblem
                ? 'true'
                : undefined}
              aria-describedby={attempted && destinationProblem
                ? `${uid}-destination-problem`
                : undefined}
            />
            {#if href && href !== address.trim() && !destinationProblem}<p
                class="link-dialog-hint"
              >
                {t('linkDestination', { href })}
              </p>{/if}
          </div>
        {/if}
      {/if}
      {#if attempted && destinationProblem}<p
          id={`${uid}-destination-problem`}
          class="link-dialog-problem"
          role="alert"
        >
          {destinationProblem}
        </p>{/if}
    </fieldset>
    <div class="link-dialog-actions">
      {#if onremove && value?.href}<button
          class="button-secondary"
          type="button"
          onclick={() => {
            onremove();
            onclose();
          }}
        >
          {t('removeLink')}
        </button>{/if}
      <button class="button-primary" type="submit">{t('useLink')}</button>
    </div>
  </form>
</EditorDialog>

<style>
  .link-dialog {
    display: grid;
    gap: 1rem;
  }

  .link-dialog .field {
    display: grid;
    gap: 0.35rem;
  }

  .link-dialog input:not([type='radio']),
  .link-dialog select {
    width: 100%;
    min-height: 2.5rem;
  }

  .link-dialog-optional {
    margin-inline-start: 0.5em;
    color: var(--cms-admin-muted, currentColor);
    font-weight: 400;
  }

  .link-dialog-destination {
    display: grid;
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .link-dialog-destination legend {
    margin-block-end: 0.35rem;
    padding: 0;
    font-weight: 600;
  }

  .link-dialog-choice {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .link-dialog-option {
    display: grid;
    gap: 0.25rem;
    margin-inline-start: 1.6rem;
  }

  .link-dialog-hint {
    margin: 0;
    overflow-wrap: anywhere;
    color: var(--cms-admin-muted, currentColor);
    font-size: 0.875rem;
  }

  .link-dialog-problem,
  .link-dialog-issues {
    margin: 0;
    color: var(--cms-admin-danger, #9b1c1c);
    font-size: 0.875rem;
  }

  .link-dialog-issues {
    display: grid;
    gap: 0.25rem;
  }

  .link-dialog-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
