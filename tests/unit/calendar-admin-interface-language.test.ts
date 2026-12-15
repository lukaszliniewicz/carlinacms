// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { page } from '$app/state';
import CalendarAdminScreen from '@carlinacms/module-calendar/components/CalendarAdminScreen.svelte';
import CalendarChannelSetupScreen from '@carlinacms/module-calendar/components/CalendarChannelSetupScreen.svelte';

describe('Calendar administration in the interface language', () => {
  afterEach(() => {
    page.data = {};
    document.body.replaceChildren();
  });

  it('shows the connection screen in Polish', async () => {
    page.data = { interfaceLanguage: 'pl' };
    const host = document.createElement('div');
    document.body.append(host);
    const screen = flushSync(() =>
      mount(CalendarAdminScreen, {
        target: host,
        props: {
          data: {
            connections: [],
            providerActions: [
              {
                id: 'configured-channel',
                label: 'Add a configured channel',
                description: 'Server fallback description.',
                href: '/admin/calendar/setup',
                primary: true
              }
            ],
            updateRequestId: 'update-1',
            stateRequestId: 'state-1',
            refreshRequestId: 'refresh-1'
          }
        }
      })
    );

    expect(host.textContent).toContain('Połączenia kalendarzy');
    expect(host.textContent).toContain('Zarządzanie dostępnością');
    expect(host.textContent).toContain('Nie ma jeszcze połączeń kalendarzy.');
    expect(host.textContent).toContain('Dodaj skonfigurowany kanał');
    expect(host.textContent).not.toContain('Calendar connections');
    expect(host.textContent).not.toContain('Server fallback description.');
    await unmount(screen);
  });

  it('shows the channel setup screen in Polish', async () => {
    page.data = { interfaceLanguage: 'pl' };
    const host = document.createElement('div');
    document.body.append(host);
    const screen = flushSync(() =>
      mount(CalendarChannelSetupScreen, {
        target: host,
        props: {
          data: { channels: [], requestId: 'request-1' }
        }
      })
    );

    expect(host.textContent).toContain('Dodaj kanał kalendarza');
    expect(host.textContent).toContain('Konfiguracja dostawcy');
    expect(host.textContent).toContain(
      'Nie skonfigurowano jeszcze żadnych kanałów.'
    );
    expect(host.textContent).not.toContain('Add a calendar channel');
    await unmount(screen);
  });
});
