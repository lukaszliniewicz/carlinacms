// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import EditorIssueSummary from '@carlinacms/sveltekit/components/admin/EditorIssueSummary.svelte';

const text = (element: Element) =>
  element.textContent?.replace(/\s+/gu, ' ').trim();

describe('editor issue summary', () => {
  afterEach(() => document.body.replaceChildren());

  it('separates the page, the message and the link to the full editor', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const onfocus = vi.fn();
    const summary = flushSync(() =>
      mount(EditorIssueSummary, {
        target,
        props: {
          heading: 'Publishing is blocked until these are fixed',
          issues: [
            {
              message: 'A page heading is required.',
              target: 'h1',
              side: 'target'
            },
            {
              message: 'The social image needs localized alt text.',
              target: 'socialImageAlt',
              side: 'source'
            }
          ],
          sideLabels: { source: 'English', target: 'German' },
          onfocus,
          canFocus: (field: string) => field === 'h1',
          elsewhere: {
            href: '/admin/edit/en/about',
            label: 'Fix this in the full editor'
          }
        }
      })
    );

    const [focusable, elsewhere] = target.querySelectorAll('li');
    expect(text(focusable)).toBe('German: A page heading is required.');
    expect(text(elsewhere)).toBe(
      'English: The social image needs localized alt text. Fix this in the full editor'
    );
    const link = elsewhere.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/admin/edit/en/about');
    expect(link.hasAttribute('data-sveltekit-reload')).toBe(true);

    focusable.querySelector('button')!.click();
    expect(onfocus).toHaveBeenCalledWith('h1');
    await unmount(summary);
  });
});
