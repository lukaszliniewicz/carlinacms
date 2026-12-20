<script lang="ts" module>
  /** The languages offered by name; any other is typed as a code. */
  const commonLanguages = [
    'ar',
    'cs',
    'da',
    'de',
    'el',
    'en',
    'es',
    'fi',
    'fr',
    'grc',
    'he',
    'hi',
    'hu',
    'it',
    'ja',
    'ko',
    'la',
    'nl',
    'nb',
    'pl',
    'pt',
    'ro',
    'ru',
    'sa',
    'sk',
    'sv',
    'tr',
    'uk',
    'zh'
  ] as const;

  /** A language tag in its canonical form, or nothing if it is not one. */
  function canonicalLanguage(value: string): string | undefined {
    try {
      return Intl.getCanonicalLocales(value.trim())[0];
    } catch {
      return undefined;
    }
  }
</script>

<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import EditorDialog from './EditorDialog.svelte';
  import { languageMarkDialogText } from './language-mark-dialog.text';

  const t = useInterfaceText(languageMarkDialogText);
  const tc = useInterfaceText(commonText);
  const format = useInterfaceFormat();

  const {
    value,
    onsave,
    onremove,
    onclose
  }: {
    /** The language of a mark being edited; a new mark has none. */
    value?: string;
    onsave: (language: string) => void;
    /** Offered only for an existing mark. */
    onremove?: () => void;
    onclose: () => void;
  } = $props();

  const OTHER = '';
  const uid = $props.id();
  const collator = $derived(new Intl.Collator(format.language));
  const offered = $derived(
    [...commonLanguages].sort((left, right) =>
      collator.compare(format.languageName(left), format.languageName(right))
    )
  );
  const initial = untrack(() => (value ? canonicalLanguage(value) : undefined));
  const listed = (code: string | undefined): code is string =>
    code !== undefined && (commonLanguages as readonly string[]).includes(code);

  let choice = $state(
    untrack(() =>
      initial && listed(initial) ? initial : initial ? OTHER : 'en'
    )
  );
  let code = $state(
    untrack(() => (initial && !listed(initial) ? initial : ''))
  );
  let attempted = $state(false);
  let select = $state<HTMLSelectElement>();
  let codeInput = $state<HTMLInputElement>();

  const codeProblem = $derived(
    choice !== OTHER
      ? undefined
      : !code.trim()
        ? t('codeMissing')
        : canonicalLanguage(code)
          ? undefined
          : t('codeInvalid')
  );

  onMount(() => {
    (choice === OTHER ? codeInput : select)?.focus();
  });

  const save = (event: SubmitEvent) => {
    event.preventDefault();
    attempted = true;
    if (codeProblem) {
      codeInput?.focus();
      return;
    }
    const language = choice === OTHER ? canonicalLanguage(code) : choice;
    if (!language) return;
    onsave(language);
    onclose();
  };

  const label = (language: string) =>
    `${format.languageName(language, 'standalone')} (${language})`;
</script>

<EditorDialog
  title={t('title')}
  description={t('explanation')}
  closeLabel={tc('close')}
  size="medium"
  {onclose}
>
  <form class="language-mark-dialog" novalidate onsubmit={save}>
    <div class="field">
      <label for={`${uid}-language`}>{t('language')}</label>
      <select id={`${uid}-language`} bind:this={select} bind:value={choice}>
        {#each offered as language (language)}<option value={language}>
            {label(language)}
          </option>{/each}
        <option value={OTHER}>{t('anotherLanguage')}</option>
      </select>
    </div>
    {#if choice === OTHER}
      <div class="field">
        <label for={`${uid}-code`}>{t('code')}</label>
        <input
          id={`${uid}-code`}
          bind:this={codeInput}
          bind:value={code}
          autocomplete="off"
          spellcheck="false"
          aria-invalid={attempted && codeProblem ? 'true' : undefined}
          aria-describedby={`${uid}-code-hint${attempted && codeProblem ? ` ${uid}-code-problem` : ''}`}
        />
        <p id={`${uid}-code-hint`} class="language-mark-hint">
          {t('codeHint')}
        </p>
        {#if attempted && codeProblem}<p
            id={`${uid}-code-problem`}
            class="language-mark-problem"
            role="alert"
          >
            {codeProblem}
          </p>{/if}
      </div>
    {/if}
    <div class="language-mark-actions">
      {#if onremove && value}<button
          class="button-secondary"
          type="button"
          onclick={() => {
            onremove();
            onclose();
          }}
        >
          {t('removeMark')}
        </button>{/if}
      <button class="button-primary" type="submit">{t('apply')}</button>
    </div>
  </form>
</EditorDialog>

<style>
  .language-mark-dialog {
    display: grid;
    gap: 1rem;
  }

  .language-mark-dialog .field {
    display: grid;
    gap: 0.35rem;
  }

  .language-mark-dialog input,
  .language-mark-dialog select {
    width: 100%;
    min-height: 2.5rem;
  }

  .language-mark-hint {
    margin: 0;
    color: var(--cms-admin-muted, currentColor);
    font-size: 0.875rem;
  }

  .language-mark-problem {
    margin: 0;
    font-weight: 600;
  }

  .language-mark-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
