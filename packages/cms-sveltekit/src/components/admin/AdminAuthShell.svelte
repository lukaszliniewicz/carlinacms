<script lang="ts">
  import InterfaceLanguageMenu from './InterfaceLanguageMenu.svelte';
  import { accountText } from './account.text';
  import { useInterfaceText } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';

  const {
    title,
    description,
    brand,
    children
  }: {
    title: string;
    description?: string;
    brand?: {
      name: string;
      editorName?: string;
      logo?: {
        path: string;
        width: number;
        height: number;
      };
    };
    children: import('svelte').Snippet;
  } = $props();

  const t = useInterfaceText(accountText);
</script>

<main id="main-content" class="auth-page">
  <section class="auth-card" aria-labelledby="cms-auth-title">
    <header class="auth-card-heading">
      {#if brand?.logo}
        <img
          src={brand.logo.path}
          alt=""
          width={brand.logo.width}
          height={brand.logo.height}
        />
      {/if}
      <p class="auth-site">
        {brand?.editorName ?? t('editorName', { site: brand?.name ?? 'CMS' })}
      </p>
      <h1 id="cms-auth-title">{title}</h1>
      {#if description}<p>{description}</p>{/if}
    </header>
    <div class="auth-card-content">
      {@render children()}
    </div>
  </section>
  <div class="auth-language">
    <InterfaceLanguageMenu />
  </div>
</main>

<style>
  .auth-language {
    display: flex;
    justify-content: flex-end;
    width: min(100%, 42rem);
    margin-top: 1rem;
  }
</style>
