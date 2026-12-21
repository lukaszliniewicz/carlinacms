<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/kit-compat';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { calendarAdminText } from './calendar-admin.text';

  const { data, form }: { data: any; form?: any } = $props();
  const t = useInterfaceText(calendarAdminText);
  const format = useInterfaceFormat();

  const selected = $derived(data.selected);
  const selectedValues = $derived(
    form?.values?.connectionId === selected?.id ? form.values : undefined
  );

  function stateLabel(state: string): string {
    switch (state) {
      case 'active':
        return t('active');
      case 'paused':
        return t('paused');
      case 'revoked':
        return t('revoked');
      case 'cancelled':
        return t('cancelled');
      default:
        return state;
    }
  }

  function syncLabel(state: string): string {
    switch (state) {
      case 'never-synced':
        return t('syncNeverSynced');
      case 'running':
        return t('syncRunning');
      case 'healthy':
        return t('syncHealthy');
      case 'stale':
        return t('syncStale');
      case 'error':
        return t('syncError');
      default:
        return t('syncError');
    }
  }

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

  function providerLabel(providerKey: string): string {
    if (providerKey === 'google-calendar') return 'Google Calendar';
    if (providerKey === 'icalendar') return 'iCalendar';
    return providerKey;
  }

  function deliveryLabel(state: string): string {
    switch (state) {
      case 'pending':
        return t('deliveryPending');
      case 'applied':
        return t('deliveryApplied');
      case 'ignored-stale':
        return t('deliveryIgnoredStale');
      case 'suppressed':
        return t('deliverySuppressed');
      case 'error':
        return t('deliveryError');
      default:
        return state;
    }
  }

  function providerActionLabel(action: any): string {
    return action.id === 'configured-channel'
      ? t('addConfiguredChannel')
      : action.label;
  }

  function providerActionDescription(action: any): string {
    return action.id === 'configured-channel'
      ? t('configuredChannelDescription')
      : action.description;
  }

  function instant(value?: string): string {
    if (!value) return '—';
    const parsed = new Date(value);
    if (!Number.isFinite(parsed.getTime())) return '—';
    return format.date(parsed, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'UTC'
    });
  }

  function day(value: string): string {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    if (!Number.isFinite(parsed.getTime())) return value;
    return format.date(parsed, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC'
    });
  }
</script>

<svelte:head>
  <title>{t('title')} · CarlinaCMS</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<main class="calendar-admin" aria-labelledby="calendar-admin-title">
  <header class="page-heading">
    <div class="heading-copy">
      <p class="eyebrow">{t('eyebrow')}</p>
      <h1 id="calendar-admin-title">{t('title')}</h1>
      <p class="intro">{t('intro')}</p>
    </div>

    {#if data.providerActions?.length}
      <div class="provider-actions" aria-label={t('addConnection')}>
        {#each data.providerActions as action (action.id)}
          <a
            class={{ primary: action.primary }}
            href={cmsPath(action.href as `/${string}`)}
          >
            <strong>{providerActionLabel(action)}</strong>
            <span>{providerActionDescription(action)}</span>
          </a>
        {/each}
      </div>
    {/if}
  </header>

  {#if data.error || form?.message}
    <div class="notice" role="alert" aria-live="assertive">
      {data.error ?? form.message}
    </div>
  {/if}

  <div class="workspace">
    <aside class="connection-rail" aria-labelledby="connection-list-title">
      <div class="rail-heading">
        <h2 id="connection-list-title">
          {t('connections')}
        </h2>
        <span>{data.connections?.length ?? 0}</span>
      </div>

      {#if data.connections?.length}
        <nav aria-label={t('connections')}>
          {#each data.connections as connection (connection.id)}
            <a
              class={{ selected: connection.id === selected?.id }}
              href={cmsPath(
                `/admin/calendar?connectionId=${encodeURIComponent(connection.id)}` as `/${string}`
              )}
              aria-current={connection.id === selected?.id ? 'page' : undefined}
            >
              <span class={`state-dot ${connection.state}`} aria-hidden="true"
              ></span>
              <span class="connection-name">
                <strong>{connection.label}</strong>
                <small>
                  {providerLabel(connection.providerKey)} · {directionLabel(
                    connection.direction
                  )}
                </small>
              </span>
              <span class="rail-state">{stateLabel(connection.state)}</span>
            </a>
          {/each}
        </nav>
      {:else}
        <p class="empty rail-empty">{t('emptyConnections')}</p>
      {/if}
    </aside>

    <section class="connection-detail" aria-live="polite">
      {#if selected}
        <header class="connection-heading">
          <div>
            <p class="connection-meta">
              {providerLabel(selected.providerKey)} · {directionLabel(
                selected.direction
              )}
            </p>
            <h2>{selected.label}</h2>
            <p>{selected.timezone}</p>
          </div>
          <div class={`sync-badge ${selected.sync.status}`}>
            <span aria-hidden="true"></span>
            {syncLabel(selected.sync.status)}
          </div>
        </header>

        <dl class="health-strip">
          <div>
            <dt>{t('lastSuccess')}</dt>
            <dd>{instant(selected.sync.lastSuccessAt)}</dd>
          </div>
          <div>
            <dt>{t('nextCheck')}</dt>
            <dd>{instant(selected.sync.nextReconcileAt)}</dd>
          </div>
          <div>
            <dt>{t('failureCount')}</dt>
            <dd class={{ warning: selected.sync.consecutiveFailures > 0 }}>
              {selected.sync.consecutiveFailures}
            </dd>
          </div>
          <div>
            <dt>{t('state')}</dt>
            <dd>{stateLabel(selected.state)}</dd>
          </div>
        </dl>

        <div class="state-actions" aria-label={t('connectionActions')}>
          {#if data.manualRefresh && selected.state === 'active'}
            <form method="POST" action="?/refresh">
              <input type="hidden" name="connectionId" value={selected.id} />
              <input
                type="hidden"
                name="requestId"
                value={data.refreshRequestId}
              />
              <button type="submit" class="quiet">{t('refreshNow')}</button>
            </form>
          {/if}
          {#if selected.state === 'active'}
            <form method="POST" action="?/pause">
              <input type="hidden" name="connectionId" value={selected.id} />
              <input
                type="hidden"
                name="lockVersion"
                value={selected.version}
              />
              <input
                type="hidden"
                name="requestId"
                value={data.stateRequestId}
              />
              <button type="submit" class="quiet">{t('pause')}</button>
            </form>
          {:else if selected.state === 'paused'}
            <form method="POST" action="?/resume">
              <input type="hidden" name="connectionId" value={selected.id} />
              <input
                type="hidden"
                name="lockVersion"
                value={selected.version}
              />
              <input
                type="hidden"
                name="requestId"
                value={data.stateRequestId}
              />
              <button type="submit">{t('resume')}</button>
            </form>
          {/if}
        </div>

        <section class="record-section" aria-labelledby="calendar-events-title">
          <header class="section-heading">
            <div>
              <p class="section-kicker">
                {String(data.events?.length ?? 0).padStart(2, '0')}
              </p>
              <h3 id="calendar-events-title">
                {t('events')}
              </h3>
            </div>
          </header>
          {#if data.events?.length}
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('period')}</th>
                    <th>{t('state')}</th>
                    <th>{t('delivery')}</th>
                    <th>{t('updated')}</th>
                  </tr>
                </thead>
                <tbody>
                  {#each data.events as event (event.id)}
                    <tr>
                      <td class="period">
                        <strong>{day(event.startDate)}</strong><span
                          aria-hidden="true"
                        >
                          →
                        </span><strong>{day(event.endDate)}</strong>
                      </td>
                      <td>
                        <span class={`text-state ${event.state}`}>
                          {stateLabel(event.state)}
                        </span>
                      </td>
                      <td>{deliveryLabel(event.constraintDeliveryState)}</td>
                      <td>{instant(event.updatedAt)}</td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {:else}
            <p class="empty">{t('noEvents')}</p>
          {/if}
        </section>

        {#if selected.direction !== 'import'}
          <section
            class="record-section"
            aria-labelledby="calendar-publications-title"
          >
            <header class="section-heading">
              <div>
                <p class="section-kicker">
                  {String(data.publications?.length ?? 0).padStart(2, '0')}
                </p>
                <h3 id="calendar-publications-title">
                  {t('publications')}
                </h3>
              </div>
            </header>
            {#if data.publications?.length}
              <ol class="publication-list">
                {#each data.publications as publication, index (publication.id)}
                  <li>
                    <span class="publication-index">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <strong>{stateLabel(publication.state)}</strong>
                    <span>{instant(publication.lastPublishedAt)}</span>
                  </li>
                {/each}
              </ol>
            {:else}
              <p class="empty">{t('noPublications')}</p>
            {/if}
          </section>
        {/if}

        {#if selected.state !== 'revoked'}
          <details class="settings" open={Boolean(form?.values)}>
            <summary>{t('settings')}</summary>
            <p>{t('setupHint')}</p>
            <form method="POST" action="?/update" class="settings-form">
              <input type="hidden" name="connectionId" value={selected.id} />
              <input
                type="hidden"
                name="lockVersion"
                value={selected.version}
              />
              <input
                type="hidden"
                name="requestId"
                value={data.updateRequestId}
              />
              <label>
                <span>{t('editConnection')}</span>
                <input
                  name="label"
                  required
                  maxlength="255"
                  value={selectedValues?.label ?? selected.label}
                />
              </label>
              <label>
                <span>{t('direction')}</span>
                <select
                  name="direction"
                  value={selectedValues?.direction ?? selected.direction}
                >
                  <option value="import">{t('directionImport')}</option>
                  <option value="export">{t('directionExport')}</option>
                  <option value="bidirectional">
                    {t('directionBidirectional')}
                  </option>
                </select>
              </label>
              <label>
                <span>{t('timezone')}</span>
                <input
                  name="timezone"
                  required
                  maxlength="64"
                  value={selectedValues?.timezone ?? selected.timezone}
                />
              </label>
              <label>
                <span>{t('warnAfter')}</span>
                <span class="compound-field">
                  <input
                    name="stalenessMinutes"
                    type="number"
                    min="5"
                    max="43200"
                    step="1"
                    value={selectedValues?.stalenessMinutes ??
                      Math.floor(selected.stalenessThresholdSeconds / 60)}
                  />
                  <span>{t('minutes')}</span>
                </span>
              </label>
              <button type="submit">{t('saveChanges')}</button>
            </form>
          </details>

          <details class="danger-zone">
            <summary>{t('revoke')}</summary>
            <form method="POST" action="?/revoke">
              <input type="hidden" name="connectionId" value={selected.id} />
              <input
                type="hidden"
                name="lockVersion"
                value={selected.version}
              />
              <input
                type="hidden"
                name="requestId"
                value={data.stateRequestId}
              />
              <label class="confirmation">
                <input
                  type="checkbox"
                  name="confirmation"
                  value="revoke"
                  required
                />
                <span>{t('revokeConfirm')}</span>
              </label>
              <button type="submit">{t('revokeConnection')}</button>
            </form>
          </details>
        {/if}
      {:else}
        <div class="empty-detail">
          <span aria-hidden="true">↗</span>
          <p>{t('emptyConnections')}</p>
        </div>
      {/if}
    </section>
  </div>
</main>

<style>
  :global(body) {
    background: var(--cms-admin-canvas);
  }
  .calendar-admin {
    max-width: 94rem;
    margin: 0 auto;
    padding: clamp(1.2rem, 3vw, 3rem);
    color: var(--cms-admin-ink);
  }
  .page-heading {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(18rem, 31rem);
    gap: clamp(2rem, 6vw, 7rem);
    align-items: end;
    padding: clamp(1.4rem, 3vw, 3.4rem) 0 clamp(2rem, 4vw, 4.5rem);
  }
  .heading-copy {
    max-width: 48rem;
  }
  .eyebrow,
  .section-kicker {
    margin: 0 0 0.8rem;
    color: var(--cms-admin-primary);
    font-size: 0.7rem;
    font-weight: 760;
    letter-spacing: 0.15em;
    text-transform: uppercase;
  }
  h1,
  h2,
  h3,
  p {
    margin-top: 0;
  }
  h1 {
    max-width: 12ch;
    margin-bottom: 1rem;
    font-family: var(--cms-admin-heading-font);
    font-size: clamp(2.7rem, 6vw, 5.2rem);
    font-weight: 570;
    letter-spacing: -0.055em;
    line-height: 0.94;
  }
  .intro {
    max-width: 47rem;
    margin-bottom: 0;
    color: var(--cms-admin-muted);
    font-size: clamp(1rem, 1.3vw, 1.18rem);
    line-height: 1.65;
  }
  .provider-actions {
    display: grid;
    gap: 0.7rem;
  }
  .provider-actions a {
    display: grid;
    gap: 0.35rem;
    padding: 1rem 1.1rem;
    border: var(--cms-admin-border-width) solid var(--cms-admin-line);
    border-radius: var(--cms-admin-radius-small);
    color: inherit;
    text-decoration: none;
    transition:
      border-color 0.16s ease,
      transform 0.16s ease;
  }
  .provider-actions a:hover {
    border-color: var(--cms-admin-primary);
    transform: translateY(-1px);
  }
  .provider-actions a.primary {
    background: var(--cms-admin-primary);
    color: var(--cms-admin-primary-contrast);
    border-color: var(--cms-admin-primary);
  }
  .provider-actions span {
    opacity: 0.72;
    font-size: 0.86rem;
    line-height: 1.45;
  }
  .notice {
    margin-bottom: 1.5rem;
    padding: 1rem 1.2rem;
    border-left: 0.22rem solid var(--cms-admin-danger);
    background: var(--cms-admin-danger-surface);
  }
  .workspace {
    display: grid;
    grid-template-columns: minmax(16rem, 18rem) minmax(0, 1fr);
    min-height: 44rem;
    border-top: var(--cms-admin-border-width) solid var(--cms-admin-line);
    border-bottom: var(--cms-admin-border-width) solid var(--cms-admin-line);
  }
  .connection-rail {
    padding: 1.4rem 1.2rem 2rem 0;
    border-right: var(--cms-admin-border-width) solid var(--cms-admin-line);
  }
  .rail-heading {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    padding: 0 0.8rem 1.2rem;
  }
  .rail-heading h2 {
    margin: 0;
    font-size: 0.78rem;
    letter-spacing: 0.09em;
    text-transform: uppercase;
  }
  .rail-heading span {
    color: var(--cms-admin-muted);
    font-variant-numeric: tabular-nums;
  }
  .connection-rail nav {
    display: grid;
    gap: 0.25rem;
  }
  .connection-rail a {
    display: grid;
    grid-template-columns: 0.55rem minmax(0, 1fr) auto;
    gap: 0.75rem;
    align-items: center;
    padding: 0.9rem 0.75rem;
    border-radius: var(--cms-admin-radius-small);
    color: inherit;
    text-decoration: none;
  }
  .connection-rail a:hover {
    background: var(--cms-admin-subtle);
  }
  .connection-rail a.selected {
    background: var(--cms-admin-selected);
  }
  .state-dot {
    width: 0.48rem;
    height: 0.48rem;
    border-radius: 50%;
    background: var(--cms-admin-muted);
  }
  .state-dot.active {
    background: var(--cms-admin-success);
  }
  .state-dot.paused {
    background: var(--cms-admin-warning);
  }
  .connection-name {
    min-width: 0;
    display: grid;
    gap: 0.18rem;
  }
  .connection-name strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.93rem;
  }
  .connection-name small {
    overflow: hidden;
    color: var(--cms-admin-muted);
    font-size: 0.72rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rail-state {
    color: var(--cms-admin-muted);
    font-size: 0.68rem;
  }
  .connection-detail {
    min-width: 0;
    padding: clamp(1.4rem, 3.3vw, 3.5rem);
    container-type: inline-size;
  }
  .connection-heading {
    display: flex;
    justify-content: space-between;
    gap: 2rem;
    align-items: flex-start;
    padding-bottom: 2rem;
  }
  .connection-heading h2 {
    margin-bottom: 0.45rem;
    font-family: var(--cms-admin-heading-font);
    font-size: clamp(2rem, 3.4vw, 3.3rem);
    font-weight: 580;
    letter-spacing: -0.04em;
    line-height: 1;
  }
  .connection-heading p {
    margin-bottom: 0;
    color: var(--cms-admin-muted);
  }
  .connection-meta {
    margin-bottom: 0.65rem !important;
    color: var(--cms-admin-primary) !important;
    font-size: 0.72rem;
    font-weight: 720;
    letter-spacing: 0.11em;
    text-transform: uppercase;
  }
  .sync-badge {
    display: inline-flex;
    gap: 0.55rem;
    align-items: center;
    padding: 0.58rem 0.72rem;
    border: var(--cms-admin-border-width) solid var(--cms-admin-line);
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 680;
    white-space: nowrap;
  }
  .sync-badge span {
    width: 0.48rem;
    height: 0.48rem;
    border-radius: 50%;
    background: var(--cms-admin-muted);
  }
  .sync-badge.healthy span {
    background: var(--cms-admin-success);
  }
  .sync-badge.stale span,
  .sync-badge.running span {
    background: var(--cms-admin-warning);
  }
  .sync-badge.error span {
    background: var(--cms-admin-danger);
  }
  .health-strip {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    margin: 0;
    padding: 1.2rem 0;
    border-top: var(--cms-admin-border-width) solid var(--cms-admin-line);
    border-bottom: var(--cms-admin-border-width) solid var(--cms-admin-line);
  }
  .health-strip div {
    min-width: 0;
    padding: 0.25rem 1.2rem;
    border-left: var(--cms-admin-border-width) solid var(--cms-admin-line);
  }
  .health-strip div:first-child {
    padding-left: 0;
    border-left: 0;
  }
  .health-strip dt {
    margin-bottom: 0.45rem;
    color: var(--cms-admin-muted);
    font-size: 0.69rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .health-strip dd {
    margin: 0;
    overflow: hidden;
    font-size: 0.86rem;
    font-weight: 640;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .health-strip dd.warning {
    color: var(--cms-admin-warning);
  }
  .state-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.55rem;
    min-height: 3.9rem;
    padding: 0.75rem 0;
  }
  button {
    padding: 0.72rem 1rem;
    border: var(--cms-admin-border-width) solid var(--cms-admin-primary);
    border-radius: var(--cms-admin-radius-small);
    background: var(--cms-admin-primary);
    color: var(--cms-admin-primary-contrast);
    font: inherit;
    font-size: 0.82rem;
    font-weight: 690;
    cursor: pointer;
  }
  button.quiet {
    background: transparent;
    color: var(--cms-admin-ink);
    border-color: var(--cms-admin-line);
  }
  button:hover {
    filter: brightness(0.96);
  }
  .record-section {
    padding: clamp(1.6rem, 3vw, 3rem) 0;
    border-top: var(--cms-admin-border-width) solid var(--cms-admin-line);
  }
  .section-heading h3 {
    margin: 0;
    font-family: var(--cms-admin-heading-font);
    font-size: clamp(1.5rem, 2.6vw, 2.3rem);
    font-weight: 560;
    letter-spacing: -0.03em;
  }
  .section-kicker {
    margin-bottom: 0.4rem;
  }
  .table-wrap {
    overflow-x: auto;
    margin-top: 1.5rem;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.83rem;
  }
  th {
    padding: 0.7rem 0.8rem 0.7rem 0;
    border-bottom: var(--cms-admin-border-width) solid var(--cms-admin-line);
    color: var(--cms-admin-muted);
    font-size: 0.66rem;
    letter-spacing: 0.07em;
    text-align: left;
    text-transform: uppercase;
  }
  td {
    padding: 0.95rem 0.8rem 0.95rem 0;
    border-bottom: var(--cms-admin-border-width) solid var(--cms-admin-line);
    vertical-align: middle;
  }
  td:last-child,
  th:last-child {
    padding-right: 0;
    text-align: right;
  }
  .period {
    display: flex;
    gap: 0.55rem;
    align-items: center;
    white-space: nowrap;
  }
  .period span {
    color: var(--cms-admin-muted);
  }
  .text-state {
    color: var(--cms-admin-muted);
  }
  .text-state.active {
    color: var(--cms-admin-success);
  }
  .publication-list {
    margin: 1.5rem 0 0;
    padding: 0;
    list-style: none;
  }
  .publication-list li {
    display: grid;
    grid-template-columns: 2.4rem minmax(0, 1fr) auto;
    gap: 1rem;
    padding: 0.8rem 0;
    border-bottom: var(--cms-admin-border-width) solid var(--cms-admin-line);
    font-size: 0.84rem;
  }
  .publication-list li > span:last-child {
    color: var(--cms-admin-muted);
  }
  .publication-index {
    color: var(--cms-admin-primary);
    font-size: 0.7rem;
    letter-spacing: 0.08em;
  }
  .empty {
    margin: 1.25rem 0 0;
    color: var(--cms-admin-muted);
    font-size: 0.9rem;
    line-height: 1.6;
  }
  .rail-empty {
    margin: 0.5rem 0.8rem;
  }
  details {
    border-top: var(--cms-admin-border-width) solid var(--cms-admin-line);
  }
  details summary {
    padding: 1.2rem 0;
    font-weight: 690;
    cursor: pointer;
  }
  .settings > p {
    max-width: 47rem;
    margin: 0 0 1.4rem;
    color: var(--cms-admin-muted);
    font-size: 0.86rem;
    line-height: 1.6;
  }
  .settings-form {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1rem;
    padding-bottom: 2rem;
  }
  .settings-form label {
    display: grid;
    gap: 0.45rem;
    color: var(--cms-admin-muted);
    font-size: 0.74rem;
    font-weight: 650;
  }
  input,
  select {
    min-width: 0;
    width: 100%;
    box-sizing: border-box;
    padding: 0.72rem 0.78rem;
    border: var(--cms-admin-border-width) solid var(--cms-admin-line);
    border-radius: var(--cms-admin-radius-small);
    background: var(--cms-admin-panel);
    color: var(--cms-admin-ink);
    font: inherit;
  }
  input:focus,
  select:focus,
  button:focus-visible,
  a:focus-visible,
  summary:focus-visible {
    outline: 0.18rem solid var(--cms-admin-focus);
    outline-offset: 0.15rem;
  }
  .compound-field {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.65rem;
  }
  .settings-form button {
    justify-self: start;
    align-self: end;
  }
  .danger-zone {
    color: var(--cms-admin-danger);
  }
  .danger-zone form {
    display: grid;
    gap: 1rem;
    padding: 0 0 2rem;
  }
  .danger-zone button {
    justify-self: start;
    border-color: var(--cms-admin-danger);
    background: var(--cms-admin-danger);
    color: #fff;
  }
  .confirmation {
    display: flex;
    gap: 0.7rem;
    align-items: flex-start;
    max-width: 42rem;
    color: var(--cms-admin-ink);
    font-size: 0.86rem;
    line-height: 1.5;
  }
  .confirmation input {
    flex: 0 0 auto;
    width: 1rem;
    margin-top: 0.2rem;
  }
  .empty-detail {
    min-height: 35rem;
    display: grid;
    place-content: center;
    justify-items: center;
    color: var(--cms-admin-muted);
    text-align: center;
  }
  .empty-detail span {
    color: var(--cms-admin-line);
    font-family: var(--cms-admin-heading-font);
    font-size: 5rem;
    font-weight: 300;
  }

  @container (max-width: 48rem) {
    .health-strip {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      row-gap: 1rem;
    }
    .health-strip div:nth-child(3) {
      padding-left: 0;
      border-left: 0;
    }
  }

  @media (max-width: 68rem) {
    .page-heading {
      grid-template-columns: 1fr;
    }
    .provider-actions {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .workspace {
      grid-template-columns: 15rem minmax(0, 1fr);
    }
    .health-strip {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      row-gap: 1rem;
    }
    .health-strip div:nth-child(3) {
      padding-left: 0;
      border-left: 0;
    }
  }

  @media (max-width: 48rem) {
    .calendar-admin {
      padding: 1rem;
    }
    .page-heading {
      padding-top: 1.2rem;
      gap: 1.6rem;
    }
    h1 {
      font-size: clamp(2.6rem, 14vw, 4.2rem);
    }
    .provider-actions {
      grid-template-columns: 1fr;
    }
    .workspace {
      display: block;
      border-bottom: 0;
    }
    .connection-rail {
      padding: 1.1rem 0;
      border-right: 0;
      border-bottom: var(--cms-admin-border-width) solid var(--cms-admin-line);
    }
    .connection-rail nav {
      display: flex;
      overflow-x: auto;
      scroll-snap-type: x proximity;
      padding-bottom: 0.35rem;
    }
    .connection-rail a {
      flex: 0 0 min(18rem, 85vw);
      scroll-snap-align: start;
    }
    .connection-detail {
      padding: 1.5rem 0;
    }
    .connection-heading {
      display: grid;
      gap: 1rem;
    }
    .sync-badge {
      justify-self: start;
    }
    .health-strip {
      grid-template-columns: 1fr 1fr;
    }
    .health-strip div {
      padding: 0.35rem 0.8rem;
    }
    .health-strip div:nth-child(odd) {
      padding-left: 0;
      border-left: 0;
    }
    .health-strip div:nth-child(even) {
      padding-right: 0;
    }
    .settings-form {
      grid-template-columns: 1fr;
    }
    .publication-list li {
      grid-template-columns: 2.2rem minmax(0, 1fr);
    }
    .publication-list li > span:last-child {
      grid-column: 2;
    }
    td,
    th {
      min-width: 8rem;
    }
    td.period,
    th:first-child {
      min-width: 17rem;
    }
  }
</style>
