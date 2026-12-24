<script lang="ts">
  import { resolve } from '$app/paths';

  const {
    locales
  }: {
    locales: { code: string; nativeName: string; englishName: string }[];
  } = $props();
</script>

<ul class="language-list">
  {#each locales as locale (locale.code)}
    <li>
      <a
        href={resolve('/[locale]', { locale: locale.code })}
        hreflang={locale.code}
        lang={locale.code}
      >
        <span class="language-native">{locale.nativeName}</span>
        {#if locale.englishName !== locale.nativeName}
          <span class="language-english" lang="en">{locale.englishName}</span>
        {/if}
      </a>
    </li>
  {/each}
</ul>

<style>
  .language-list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .language-list a {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 1rem;
    padding-block: 0.7rem;
    text-decoration: none;
  }

  .language-native {
    font-size: var(--text-title);
    font-weight: var(--cms-typography-heading-weight);
    line-height: 1.15;
  }

  .language-english {
    color: var(--cms-color-muted-text);
  }

  .language-list a:hover .language-native,
  .language-list a:focus-visible .language-native {
    text-decoration: underline;
    text-decoration-thickness: 2px;
    text-underline-offset: 0.2em;
  }
</style>
