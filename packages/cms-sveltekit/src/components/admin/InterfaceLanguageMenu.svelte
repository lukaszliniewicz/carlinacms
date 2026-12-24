<script lang="ts">
  import { cmsPath } from '../../paths';
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import { onMount } from 'svelte';
  import { commonText } from '../../i18n/common.text';
  import {
    interfaceLanguageNames,
    interfaceLanguages,
    isInterfaceLanguage
  } from '../../i18n/interface-languages';
  import {
    currentInterfaceLanguage,
    useInterfaceText
  } from '../../i18n/use-interface-text.svelte';

  /**
   * Chooses the interface language. Without JavaScript the form posts and the
   * server redirects back; with it the choice applies in place.
   */
  const t = useInterfaceText(commonText);
  const action = cmsPath('/api/interface-language');
  let enhanced = $state(false);
  let pending = $state(false);
  let failed = $state(false);
  const current = $derived(currentInterfaceLanguage());
  const returnPath = $derived(`${page.url.pathname}${page.url.search}`);

  onMount(() => {
    enhanced = true;
  });

  async function choose(language: string) {
    if (!isInterfaceLanguage(language) || language === current) return;
    pending = true;
    failed = false;
    try {
      const response = await fetch(action, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ language })
      });
      if (!response.ok) throw new Error(`Status ${response.status}`);
      await invalidateAll();
      document.documentElement.lang = language;
    } catch {
      failed = true;
    } finally {
      pending = false;
    }
  }
</script>

<form
  class="interface-language"
  method="post"
  {action}
  lang={current}
  onsubmit={(event) => {
    if (enhanced) event.preventDefault();
  }}
>
  <label class="visually-hidden" for="interface-language-choice">
    {t('interfaceLanguage')}
  </label>
  <select
    id="interface-language-choice"
    name="language"
    value={current}
    disabled={pending}
    onchange={(event) => void choose(event.currentTarget.value)}
  >
    {#each interfaceLanguages as language (language)}
      <option value={language} lang={language}>
        {interfaceLanguageNames[language]}
      </option>
    {/each}
  </select>
  <input type="hidden" name="return" value={returnPath} />
  {#if !enhanced}
    <button type="submit">{t('changeInterfaceLanguage')}</button>
  {/if}
  {#if failed}
    <span class="interface-language-error" role="status">
      {t('unexpectedResponse')}
    </span>
  {/if}
</form>

<style>
  .interface-language {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
  }

  .interface-language select {
    min-height: 2.75rem;
    padding: 0;
    border: 1px solid var(--cms-admin-line);
    border-radius: var(--cms-admin-radius);
    color: inherit;
    background: var(--cms-admin-panel);
    font: inherit;
  }

  .interface-language-error {
    font-size: 0.875rem;
  }
</style>
