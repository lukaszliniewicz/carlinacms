// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, tick, unmount } from 'svelte';
import AltchaWidget from '@carlinacms/integration-altcha/components/AltchaWidget.svelte';

let component: ReturnType<typeof mount> | undefined;

afterEach(async () => {
  if (component) await unmount(component);
  component = undefined;
  document.body.replaceChildren();
});

describe('ALTCHA failure fallback', () => {
  it('exposes invisible verification failures and clears the fallback after recovery', async () => {
    component = mount(AltchaWidget, {
      target: document.body,
      props: {
        challengeUrl: '/challenge',
        responseField: 'proof',
        fallbackHref: '/contact',
        fallbackLabel: 'Contact us',
        unavailableMessage: 'Verification is unavailable.'
      }
    });
    const widget = document.querySelector('altcha-widget')!;
    Object.assign(widget, { configure: vi.fn().mockResolvedValue(undefined) });
    await tick();
    await vi.dynamicImportSettled();
    expect(
      document.querySelector('.carlinacms-altcha > p[role="alert"]')
    ).toBeNull();

    widget.dispatchEvent(
      new CustomEvent('statechange', { detail: { state: 'error' } })
    );
    await tick();
    expect(
      document.querySelector('.carlinacms-altcha > p[role="alert"]')
        ?.textContent
    ).toContain('Verification is unavailable.');
    expect(
      document
        .querySelector('.carlinacms-altcha > p[role="alert"] a')
        ?.getAttribute('href')
    ).toBe('/contact');

    widget.dispatchEvent(
      new CustomEvent('statechange', { detail: { state: 'verified' } })
    );
    await tick();
    expect(
      document.querySelector('.carlinacms-altcha > p[role="alert"]')
    ).toBeNull();
  });
});
