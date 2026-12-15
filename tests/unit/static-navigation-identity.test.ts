// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { fromStore, writable } from 'svelte/store';
import type { NavItem, PageContent } from '@carlinacms/core/content-types';
import SiteHeader from '@carlinacms/sveltekit/components/SiteHeader.svelte';
import CrmAdminScreen from '@carlinacms/module-crm/components/CrmAdminScreen.svelte';

vi.mock('$app/paths', () => ({
  resolve: (path: string) => {
    if (!path.startsWith('/') || path.startsWith('//')) {
      throw new Error(`Unexpected internal destination: ${path}`);
    }
    return `/cms${path}`;
  }
}));
vi.mock('$app/navigation', () => ({ beforeNavigate: vi.fn() }));
vi.mock('$app/forms', () => ({ enhance: () => ({ destroy() {} }) }));

const teardown: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const dispose of teardown.splice(0)) await dispose();
  document.body.replaceChildren();
});
const container = () => {
  const target = document.createElement('div');
  document.body.append(target);
  return target;
};
const navItem = (id: string, href: string, external = false): NavItem => ({
  id,
  locale: 'en',
  area: 'primary',
  label: id,
  href,
  external,
  order: 0
});
const click = (button: HTMLButtonElement) => flushSync(() => button.click());
const buttonNamed = (target: ParentNode, text: string): HTMLButtonElement => {
  const button = [...target.querySelectorAll('button')].find(
    (item) => item.textContent?.trim() === text
  );
  if (!button) throw new Error(`Missing button: ${text}`);
  return button;
};
const input = (element: HTMLInputElement, value: string) =>
  flushSync(() => {
    element.value = value;
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
const crmData = { page: { items: [] }, filters: {}, selected: undefined };

describe('static debt navigation and list identity', () => {
  it('resolves internal query/hash destinations and preserves external and fragment links', () => {
    const target = container();
    const header = flushSync(() =>
      mount(SiteHeader, {
        target,
        props: {
          locale: 'en',
          currentPath: '/en',
          navigation: [
            navItem('internal', '/en/about?q=a%20b#section'),
            navItem('external', 'https://example.test/page?q=1#part', true),
            navItem('fragment', '#section'),
            navItem('protocol-relative', '//example.test/page', true)
          ]
        }
      })
    );
    teardown.push(() => unmount(header));
    const links = [
      ...target.querySelectorAll<HTMLAnchorElement>('.desktop-navigation a')
    ];
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/cms/en',
      '/cms/en/about?q=a%20b#section',
      'https://example.test/page?q=1#part',
      '#section',
      '//example.test/page'
    ]);
  });

  it('retains each navigation record DOM node when its order changes', () => {
    const target = container();
    const first = navItem('first', '/en/first');
    const second = navItem('second', '/en/second');
    const store = writable([first, second]);
    const current = fromStore(store);
    const header = flushSync(() =>
      mount(SiteHeader, {
        target,
        props: {
          locale: 'en',
          currentPath: '/en',
          get navigation() {
            return current.current;
          }
        }
      })
    );
    teardown.push(() => unmount(header));
    const before = [...target.querySelectorAll('.desktop-navigation a')];
    flushSync(() => store.set([second, first]));
    const after = [...target.querySelectorAll('.desktop-navigation a')];
    expect(after[1]).toBe(before[2]);
    expect(after[2]).toBe(before[1]);
    expect(after.map((link) => link.getAttribute('href'))).toEqual([
      '/cms/en',
      '/cms/en/second',
      '/cms/en/first'
    ]);
  });

  it('preserves a custom external language variant destination', () => {
    const target = container();
    const alternate: PageContent & { href: string } = {
      id: 'page-pl',
      seedKey: 'page:regular',
      pageGroupId: 'group',
      locale: 'pl',
      slug: 'about',
      kind: 'regular',
      status: 'published',
      translationStatus: 'current',
      h1: 'About',
      introduction: '',
      bodyHtml: '',
      lockVersion: 1,
      updatedAt: '2026-10-12T10:00:00.000Z',
      seo: { title: 'About', description: '', socialImageAlt: '' },
      href: 'https://example.test/pl/about'
    };
    const header = flushSync(() =>
      mount(SiteHeader, {
        target,
        props: {
          locale: 'en',
          currentPath: '/en',
          navigation: [],
          alternates: [alternate]
        }
      })
    );
    teardown.push(() => unmount(header));
    expect(
      target.querySelector('.language-switcher a')?.getAttribute('href')
    ).toBe('https://example.test/pl/about');
  });

  it('retains editable name rows when duplicate display values are reordered', () => {
    const target = container();
    const screen = flushSync(() =>
      mount(CrmAdminScreen, { target, props: { data: crmData } })
    );
    teardown.push(() => unmount(screen));
    click(buttonNamed(target, 'Add name'));
    const before = [
      ...target.querySelectorAll<HTMLInputElement>('input[name="nameDisplay"]')
    ];
    input(before[0]!, 'Same name');
    input(before[1]!, 'Same name');
    const secondRow = before[1]!.closest('.crm-row')!;
    click(buttonNamed(secondRow, 'Move up'));
    const after = [
      ...target.querySelectorAll<HTMLInputElement>('input[name="nameDisplay"]')
    ];
    expect(after[0]).toBe(before[1]);
    expect(after[1]).toBe(before[0]);
    expect(new FormData(after[0]!.form!).getAll('nameDisplay')).toEqual([
      'Same name',
      'Same name'
    ]);
    click(buttonNamed(after[0]!.closest('.crm-row')!, 'Remove'));
    expect(target.querySelector('input[name="nameDisplay"]')).toBe(before[0]);
  });

  it('keeps contact values and verified checkbox indices attached to their reordered row', () => {
    const target = container();
    const screen = flushSync(() =>
      mount(CrmAdminScreen, { target, props: { data: crmData } })
    );
    teardown.push(() => unmount(screen));
    click(buttonNamed(target, 'Add contact'));
    click(buttonNamed(target, 'Add contact'));
    const before = [
      ...target.querySelectorAll<HTMLInputElement>('input[name="contactValue"]')
    ];
    input(before[0]!, 'first@example.test');
    input(before[1]!, 'second@example.test');
    const checked = before[0]!
      .closest('.crm-row')!
      .querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    flushSync(() => {
      checked.checked = true;
      checked.dispatchEvent(new Event('change', { bubbles: true }));
    });
    click(buttonNamed(before[1]!.closest('.crm-row')!, 'Move up'));
    const after = [
      ...target.querySelectorAll<HTMLInputElement>('input[name="contactValue"]')
    ];
    expect(after[0]).toBe(before[1]);
    expect(after[1]).toBe(before[0]);
    expect(checked.name).toBe('contactVerified-1');
    const submitted = new FormData(after[0]!.form!);
    expect(submitted.getAll('contactValue')).toEqual([
      'second@example.test',
      'first@example.test'
    ]);
    expect(submitted.get('contactVerified-0')).toBeNull();
    expect(submitted.get('contactVerified-1')).toBe('true');
  });
});
