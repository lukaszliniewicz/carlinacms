// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import LinkDialog from '@carlinacms/sveltekit/components/admin/LinkDialog.svelte';
import { stubModalDialogs } from '../support/editable/dialog-stub';

const pages = [
  { id: 'a', title: 'Contact', href: '/en/contact' },
  { id: 'b', title: 'Rooms', href: '/en/rooms' }
];

const settle = async () => {
  for (let round = 0; round < 4; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await tick();
  }
  flushSync();
};

const open = async (
  props: Partial<Parameters<typeof mount<any, any>>[1]['props']> = {},
  response: Promise<Response> = Promise.resolve(Response.json({ pages }))
) => {
  stubModalDialogs();
  const fetchMock = vi.fn(() => response);
  vi.stubGlobal('fetch', fetchMock);
  const onsave = vi.fn();
  const onremove = vi.fn();
  const onclose = vi.fn();
  const target = document.createElement('div');
  document.body.append(target);
  const component = mount(LinkDialog, {
    target,
    props: { title: 'Add link', locale: 'en', onsave, onclose, ...props }
  });
  await settle();
  const radio = (name: string) =>
    [...target.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(
      (input) => input.parentElement?.textContent?.includes(name)
    );
  const submit = async () => {
    target.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await settle();
  };
  const type = async (selector: string, text: string) => {
    const input = target.querySelector<HTMLInputElement>(selector)!;
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
  };
  return {
    target,
    fetchMock,
    onsave,
    onremove,
    onclose,
    radio,
    submit,
    type,
    unmount: () => unmount(component)
  };
};

describe('link dialog', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('links to a published page chosen from the list', async () => {
    const dialog = await open();
    expect(dialog.fetchMock).toHaveBeenCalledWith(
      '/api/admin/link-targets?locale=en',
      expect.anything()
    );
    expect(dialog.radio('Page on this site')?.checked).toBe(true);
    const select = dialog.target.querySelector('select')!;
    expect([...select.options].map((option) => option.text)).toEqual([
      'Choose a page',
      'Contact',
      'Rooms'
    ]);
    await dialog.submit();
    expect(dialog.onsave).not.toHaveBeenCalled();
    expect(dialog.target.textContent).toContain('Choose a page.');

    select.value = '/en/rooms';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await dialog.submit();
    expect(dialog.onsave).toHaveBeenCalledWith({ href: '/en/rooms' });
    expect(dialog.onclose).toHaveBeenCalled();
    await dialog.unmount();
  });

  it('completes a bare email address and asks for required text', async () => {
    const dialog = await open({ text: 'required' });
    dialog.radio('Web, email or phone')!.click();
    await settle();
    await dialog.type('input[aria-label="Address"]', 'stay@example.org');
    expect(dialog.target.textContent).toContain(
      'Link destination: mailto:stay@example.org'
    );
    await dialog.submit();
    expect(dialog.onsave).not.toHaveBeenCalled();
    expect(dialog.target.textContent).toContain('Add the link text.');
    expect(document.activeElement?.id).toMatch(/-text$/);

    await dialog.type('input[id$="-text"]', 'Write to us');
    await dialog.submit();
    expect(dialog.onsave).toHaveBeenCalledWith({
      href: 'mailto:stay@example.org',
      label: 'Write to us'
    });
    await dialog.unmount();
  });

  it('opens an existing link where it points, and removes it', async () => {
    const internal = await open({
      value: { href: '/en/contact', label: 'Contact' },
      onremove: vi.fn()
    });
    expect(internal.radio('Page on this site')?.checked).toBe(true);
    expect(internal.target.querySelector('select')!.value).toBe('/en/contact');
    await internal.unmount();

    const external = await open({
      value: { href: 'https://example.org/map' },
      onremove: vi.fn()
    });
    expect(external.radio('Web, email or phone')?.checked).toBe(true);
    expect(
      external.target.querySelector<HTMLInputElement>(
        'input[aria-label="Address"]'
      )!.value
    ).toBe('https://example.org/map');
    const remove = [
      ...external.target.querySelectorAll<HTMLButtonElement>('button')
    ].find((button) => button.textContent === 'Remove link')!;
    remove.click();
    await settle();
    expect(external.onclose).toHaveBeenCalled();
    await external.unmount();
  });

  it('keeps to the kinds of address the field allows', async () => {
    const pagesOnly = await open({ allowedSchemes: ['internal'] });
    expect(pagesOnly.radio('Web, email or phone')).toBeUndefined();
    await pagesOnly.unmount();

    const addressesOnly = await open({ allowedSchemes: ['https', 'mailto'] });
    expect(addressesOnly.fetchMock).not.toHaveBeenCalled();
    expect(addressesOnly.radio('Page on this site')).toBeUndefined();
    await addressesOnly.type('input[aria-label="Address"]', 'tel:+48123456789');
    await addressesOnly.submit();
    expect(addressesOnly.onsave).not.toHaveBeenCalled();
    expect(addressesOnly.target.textContent).toContain(
      'This link can only go to a web address or an email address.'
    );
    await addressesOnly.unmount();
  });

  it('keeps a link a pages-only field cannot list', async () => {
    const dialog = await open({
      value: { href: '/en/about#team', label: 'Team' },
      allowedSchemes: ['internal'],
      onremove: vi.fn()
    });
    const select = dialog.target.querySelector('select')!;
    expect(select.value).toBe('/en/about#team');
    expect(select.selectedOptions[0].text).toBe('Current link: /en/about#team');
    await dialog.submit();
    expect(dialog.onsave).toHaveBeenCalledWith({
      href: '/en/about#team',
      label: 'Team'
    });
    await dialog.unmount();
  });

  it('says so when the session has ended', async () => {
    const dialog = await open(
      { allowedSchemes: ['internal'] },
      Promise.resolve(
        new Response('<!doctype html>', {
          headers: { 'content-type': 'text/html' }
        })
      )
    );
    expect(dialog.target.textContent).toContain(
      'Pages could not be loaded. Sign in again to choose one.'
    );
    await dialog.submit();
    // With no list to focus, focus goes to the choice itself.
    expect(document.activeElement).toBe(dialog.radio('Page on this site'));
    expect(
      dialog.target.querySelector('[role="alert"]')?.textContent?.trim()
    ).toBe('Choose a page.');
    await dialog.unmount();
  });

  it('falls back to an address when the page list cannot load', async () => {
    const dialog = await open(
      {},
      Promise.resolve(Response.json({ message: 'No access.' }, { status: 403 }))
    );
    expect(dialog.radio('Web, email or phone')?.checked).toBe(true);
    dialog.radio('Page on this site')!.click();
    await settle();
    expect(dialog.target.textContent).toContain('No access.');
    await dialog.unmount();
  });
});
