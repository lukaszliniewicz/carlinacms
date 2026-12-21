// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import ContentRenderer from '@carlinacms/sveltekit/components/ContentRenderer.svelte';
import {
  contentRendererLabels,
  fallbackLocaleMessages
} from '@carlinacms/sveltekit/i18n/messages';
import PageLanguageRenderer from '../support/content/PageLanguageRenderer.svelte';

vi.mock('@carlinacms/sveltekit/diagrams/mermaid', () => ({
  renderMermaidSvg: async () => ({
    svg: '<svg id="cms-mermaid-test" viewBox="0 0 100 100" aria-labelledby="diagram-title"><style>#cms-mermaid-test .node{fill:#f2eff6;stroke:#fff}#cms-mermaid-test path{marker-end:url(#arrow)}</style><title id="diagram-title">Test</title><defs><marker id="arrow"></marker></defs><rect class="node" width="80" height="40"/><path marker-end="url(#arrow)"/></svg>'
  })
}));

const teardown: (() => Promise<void>)[] = [];
const restoreDom: (() => void)[] = [];
afterEach(async () => {
  for (const dispose of teardown.splice(0)) await dispose();
  document.body.replaceChildren();
  for (const restore of restoreDom.splice(0)) restore();
  vi.unstubAllGlobals();
});

const diagramHtml =
  '<figure class="content-diagram" data-content-block="mermaid" data-diagram-title="Test"><pre class="content-diagram-source"><code>flowchart TB\nA--&gt;B</code></pre></figure>';

function stubLightboxDom() {
  for (const [prototype, name] of [
    [HTMLElement.prototype, 'scrollTo'],
    [HTMLDialogElement.prototype, 'showModal'],
    [HTMLDialogElement.prototype, 'close']
  ] as const) {
    const descriptor = Object.getOwnPropertyDescriptor(prototype, name);
    Object.defineProperty(prototype, name, {
      configurable: true,
      value: vi.fn()
    });
    restoreDom.push(() => {
      if (descriptor) Object.defineProperty(prototype, name, descriptor);
      else Reflect.deleteProperty(prototype, name);
    });
  }
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
}

describe('media viewer labels', () => {
  it('keeps the page language for the labels an override leaves out', async () => {
    stubLightboxDom();
    const german = fallbackLocaleMessages('de');
    const pageLabels = contentRendererLabels(german).lightboxLabels;
    const target = document.createElement('div');
    document.body.append(target);
    const component = flushSync(() =>
      mount(PageLanguageRenderer, {
        target,
        props: {
          messages: german,
          html: diagramHtml,
          lightboxLabels: { close: 'Eigener Text' }
        }
      })
    );
    teardown.push(() => unmount(component));
    await vi.waitFor(() =>
      expect(target.querySelector('[data-diagram-lightbox]')).not.toBeNull()
    );
    flushSync(() =>
      target
        .querySelector<HTMLButtonElement>('[data-diagram-lightbox]')!
        .click()
    );
    const viewer = document.querySelector('dialog')!;
    expect(viewer.getAttribute('aria-label')).toBe(pageLabels.viewer);
    expect(pageLabels.viewer).not.toBe('Media viewer');
    expect(viewer.textContent).toContain('Eigener Text');
    expect(viewer.textContent).toContain(pageLabels.zoomIn);
  });
});

describe('enlarged Mermaid styling', () => {
  it('namespaces theme selectors, markers and accessible labels without changing the source or colours', async () => {
    for (const [prototype, name] of [
      [HTMLElement.prototype, 'scrollTo'],
      [HTMLDialogElement.prototype, 'showModal'],
      [HTMLDialogElement.prototype, 'close']
    ] as const) {
      const descriptor = Object.getOwnPropertyDescriptor(prototype, name);
      Object.defineProperty(prototype, name, {
        configurable: true,
        value: vi.fn()
      });
      restoreDom.push(() => {
        if (descriptor) Object.defineProperty(prototype, name, descriptor);
        else Reflect.deleteProperty(prototype, name);
      });
    }
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    const target = document.createElement('div');
    document.body.append(target);
    const component = flushSync(() =>
      mount(ContentRenderer, {
        target,
        props: {
          html: '<figure class="content-diagram" data-content-block="mermaid" data-diagram-title="Test"><pre class="content-diagram-source"><code>flowchart TB\nA--&gt;B</code></pre></figure>'
        }
      })
    );
    teardown.push(() => unmount(component));
    await vi.waitFor(() =>
      expect(target.querySelector('[data-diagram-lightbox]')).not.toBeNull()
    );
    flushSync(() =>
      target
        .querySelector<HTMLButtonElement>('[data-diagram-lightbox]')!
        .click()
    );
    const cloned = document.querySelector<SVGElement>(
      '.lightbox-diagram-svg svg'
    )!;
    expect(cloned).not.toBeNull();
    expect(cloned.id).toBe('cms-mermaid-test-lightbox-1');
    expect(cloned.getAttribute('aria-labelledby')).toBe(
      'diagram-title-lightbox-1'
    );
    expect(cloned.querySelector('style')!.textContent).toBe(
      '#cms-mermaid-test-lightbox-1 .node{fill:#f2eff6;stroke:#fff}#cms-mermaid-test-lightbox-1 path{marker-end:url(#arrow-lightbox-1)}'
    );
    expect(cloned.querySelector('path')!.getAttribute('marker-end')).toBe(
      'url(#arrow-lightbox-1)'
    );
    expect(target.querySelector('svg')!.id).toBe('cms-mermaid-test');
    expect(target.querySelector('svg style')!.textContent).toContain(
      '#cms-mermaid-test .node'
    );
  });
});
