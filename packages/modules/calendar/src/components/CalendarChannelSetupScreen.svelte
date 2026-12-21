<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/kit-compat';
  import { useInterfaceText } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import type { CalendarChannelSetupScreenData } from '../types';
  import { calendarAdminText } from './calendar-admin.text';

  const {
    data,
    form
  }: {
    data: CalendarChannelSetupScreenData;
    form?: { readonly message?: string } | null;
  } = $props();

  const t = useInterfaceText(calendarAdminText);

  function directionLabel(direction: string): string {
    switch (direction) {
      case 'import':
        return t('directionImport');
      case 'export':
        return t('directionExport');
      case 'bidirectional':
        return t('directionBidirectional');
      default:
        return direction;
    }
  }
</script>

<svelte:head>
  <title>{t('setupTitle')} · CarlinaCMS</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<main class="channel-setup" aria-labelledby="channel-setup-title">
  <a class="back" href={cmsPath('/admin/calendar' as `/${string}`)}>
    {t('setupBack')}
  </a>

  <header>
    <p class="eyebrow">{t('setupEyebrow')}</p>
    <h1 id="channel-setup-title">{t('setupTitle')}</h1>
    <p class="intro">
      {t('setupIntro')}
    </p>
  </header>

  {#if form?.message}
    <div class="notice" role="alert">{form.message}</div>
  {/if}

  <section aria-labelledby="configured-channels-title">
    <div class="section-heading">
      <h2 id="configured-channels-title">{t('configuredChannels')}</h2>
      <span>{data.channels.length}</span>
    </div>

    {#if data.channels.length}
      <ol class="channel-list">
        {#each data.channels as channel, index (channel.code)}
          <li>
            <span class="number">{String(index + 1).padStart(2, '0')}</span>
            <div class="channel-copy">
              <strong>{channel.label}</strong>
              <span>
                {channel.providerLabel} · {directionLabel(channel.direction)} · {channel.timezone}
              </span>
            </div>
            {#if channel.installed}
              <span class="installed">{t('connected')}</span>
            {:else}
              <form method="POST" action="?/create">
                <input type="hidden" name="code" value={channel.code} />
                <input type="hidden" name="requestId" value={data.requestId} />
                <button type="submit">{t('verifyAndAdd')}</button>
              </form>
            {/if}
          </li>
        {/each}
      </ol>
    {:else}
      <div class="empty">
        <p>{t('noChannels')}</p>
        <span>{t('noChannelsHint')}</span>
      </div>
    {/if}
  </section>

  <aside>
    <strong>{t('whyFirst')}</strong>
    <p>
      {t('whyFirstText')}
    </p>
  </aside>
</main>

<style>
  :global(body) {
    background: var(--cms-admin-canvas);
  }
  .channel-setup {
    width: min(66rem, calc(100% - 2rem));
    margin: 0 auto;
    padding: clamp(2rem, 5vw, 5.5rem) 0;
    color: var(--cms-admin-ink);
  }
  .back {
    display: inline-block;
    margin-bottom: clamp(2.5rem, 6vw, 5rem);
    color: var(--cms-admin-muted);
    font-size: 0.8rem;
    font-weight: 680;
    text-decoration: none;
  }
  .back:hover {
    color: var(--cms-admin-primary);
  }
  header {
    max-width: 53rem;
    padding-bottom: clamp(2.5rem, 5vw, 4.5rem);
  }
  .eyebrow {
    margin: 0 0 0.8rem;
    color: var(--cms-admin-primary);
    font-size: 0.7rem;
    font-weight: 760;
    letter-spacing: 0.15em;
    text-transform: uppercase;
  }
  h1,
  h2,
  p {
    margin-top: 0;
  }
  h1 {
    max-width: 12ch;
    margin-bottom: 1rem;
    font-family: var(--cms-admin-heading-font);
    font-size: clamp(2.7rem, 7vw, 5.4rem);
    font-weight: 570;
    letter-spacing: -0.055em;
    line-height: 0.94;
  }
  .intro {
    max-width: 48rem;
    margin: 0;
    color: var(--cms-admin-muted);
    font-size: clamp(1rem, 1.6vw, 1.17rem);
    line-height: 1.68;
  }
  .notice {
    margin: 0 0 2rem;
    padding: 1rem 1.2rem;
    border-left: 0.22rem solid var(--cms-admin-danger);
    background: var(--cms-admin-danger-surface);
  }
  section {
    border-top: var(--cms-admin-border-width) solid var(--cms-admin-line);
    border-bottom: var(--cms-admin-border-width) solid var(--cms-admin-line);
  }
  .section-heading {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    padding: 1.1rem 0;
  }
  .section-heading h2 {
    margin: 0;
    font-size: 0.76rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .section-heading span {
    color: var(--cms-admin-muted);
    font-variant-numeric: tabular-nums;
  }
  .channel-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .channel-list li {
    display: grid;
    grid-template-columns: 2.5rem minmax(0, 1fr) auto;
    gap: 1rem;
    align-items: center;
    min-height: 5.3rem;
    border-top: var(--cms-admin-border-width) solid var(--cms-admin-line);
  }
  .number {
    color: var(--cms-admin-primary);
    font-size: 0.7rem;
    font-weight: 740;
    letter-spacing: 0.08em;
  }
  .channel-copy {
    display: grid;
    gap: 0.28rem;
    min-width: 0;
  }
  .channel-copy strong {
    overflow: hidden;
    font-size: 1rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .channel-copy span {
    color: var(--cms-admin-muted);
    font-size: 0.8rem;
  }
  button {
    padding: 0.72rem 1rem;
    border: var(--cms-admin-border-width) solid var(--cms-admin-primary);
    border-radius: var(--cms-admin-radius-small);
    background: var(--cms-admin-primary);
    color: var(--cms-admin-primary-contrast);
    font: inherit;
    font-size: 0.8rem;
    font-weight: 700;
    cursor: pointer;
  }
  button:hover {
    filter: brightness(0.96);
  }
  button:focus-visible,
  .back:focus-visible {
    outline: 0.18rem solid var(--cms-admin-focus);
    outline-offset: 0.15rem;
  }
  .installed {
    color: var(--cms-admin-success);
    font-size: 0.78rem;
    font-weight: 720;
  }
  .empty {
    display: grid;
    gap: 0.45rem;
    padding: 2rem 0 2.4rem;
    border-top: var(--cms-admin-border-width) solid var(--cms-admin-line);
  }
  .empty p {
    margin: 0;
    font-family: var(--cms-admin-heading-font);
    font-size: 1.7rem;
  }
  .empty span {
    max-width: 48rem;
    color: var(--cms-admin-muted);
    font-size: 0.86rem;
    line-height: 1.6;
  }
  aside {
    max-width: 47rem;
    margin-top: 2rem;
    padding-left: 1rem;
    border-left: 0.16rem solid var(--cms-admin-line);
  }
  aside strong {
    display: block;
    margin-bottom: 0.35rem;
    font-size: 0.82rem;
  }
  aside p {
    margin: 0;
    color: var(--cms-admin-muted);
    font-size: 0.82rem;
    line-height: 1.6;
  }

  @media (max-width: 38rem) {
    .channel-setup {
      width: min(100% - 2rem, 66rem);
      padding-top: 1.4rem;
    }
    .channel-list li {
      grid-template-columns: 2rem minmax(0, 1fr);
      padding: 1rem 0;
    }
    .channel-list form,
    .installed {
      grid-column: 2;
      justify-self: start;
    }
    button {
      width: 100%;
    }
  }
</style>
