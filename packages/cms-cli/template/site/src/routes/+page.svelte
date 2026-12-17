<script lang="ts">
  import { resolve } from '$app/paths';
  import '../app.css';
  import type { PageData } from './$types';

  const { data }: { data: PageData } = $props();
</script>

<!-- Only the static tier renders this page; the full tier redirects. A small
     script sends the visitor to the language they chose before or their
     browser prefers; without scripts, the refresh goes to the default. -->
<svelte:head>
  <title>{data.siteName}</title>
  <meta name="robots" content="noindex, follow" />
  <script
    src="/choose-language.js"
    data-locales={data.locales.map((locale) => locale.code).join(',')}
    data-default={data.primaryLocale}
    data-cookie={data.cookieName}
  ></script>
  <noscript>
    <meta http-equiv="refresh" content={`0; url=/${data.primaryLocale}`} />
  </noscript>
</svelte:head>

<main id="main-content" class="language-choice">
  <p class="wordmark">
    <img src="/mark.svg" alt="" width="48" height="48" />
    <span>{data.siteName}</span>
  </p>
  <ul class="language-list">
    {#each data.locales as locale (locale.code)}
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
</main>

<style>
  .language-choice {
    display: grid;
    align-content: center;
    gap: clamp(2.5rem, 6vw, 4rem);
    width: min(36rem, calc(100% - 2rem));
    min-height: 100vh;
    margin: 0 auto;
    padding-block: 3rem;
  }

  .language-choice .wordmark {
    margin: 0;
  }

  .language-list {
    display: grid;
    margin: 0;
    padding: 0;
    border-top: 1px solid rgba(24, 49, 45, 0.2);
    list-style: none;
  }

  .language-list a {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 1rem;
    padding: 1.1rem 0.25rem;
    border-bottom: 1px solid rgba(24, 49, 45, 0.2);
    text-decoration: none;
  }

  .language-native {
    font-family: var(
      --cms-typography-heading-font,
      Georgia,
      'Times New Roman',
      serif
    );
    font-size: clamp(1.75rem, 5vw, 2.6rem);
    line-height: 1.1;
    letter-spacing: -0.02em;
  }

  .language-english {
    color: var(--cms-color-primary, #315f53);
    font-size: 0.85rem;
    font-weight: 650;
  }

  .language-list a:hover .language-native,
  .language-list a:focus-visible .language-native {
    text-decoration: underline;
    text-decoration-thickness: 1px;
    text-underline-offset: 0.3rem;
  }

  .language-list a:focus-visible {
    outline: 2px solid var(--cms-color-primary, #315f53);
    outline-offset: 2px;
  }
</style>
