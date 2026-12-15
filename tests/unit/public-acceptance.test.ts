import { describe, expect, it } from 'vitest';
import { verifyPublicSite } from '../../packages/cms-cli/src/public-acceptance.mjs';

const configuration = {
  schemaVersion: 1,
  locales: ['en', 'pl'],
  forbiddenHtml: ['data-carlinacms-editor'],
  forbiddenAssetText: ['body:has(.inline-editor-toolbar)'],
  privateKeys: ['editorTheme'],
  routes: [
    {
      path: '/en',
      lang: 'en',
      maxDataBytes: 1000,
      maxScriptBytes: 1000,
      maxStyleBytes: 1000
    }
  ]
};
function transport(overrides: Record<string, string> = {}) {
  const documents: Record<string, string> = {
    '/en':
      '<html lang="en"><head><title>Example</title><meta name="description" content="A working example"><link rel="canonical" href="https://example.test/en"><link rel="alternate" hreflang="en" href="/en"><link rel="alternate" hreflang="pl" href="/pl"><link rel="stylesheet" href="/public.css"><link rel="modulepreload" href="/public.js"></head><body><h1>Example</h1></body></html>',
    '/en/__data.json': '{"type":"data","nodes":[]}',
    '/public.css': 'body{color:black}',
    '/public.js': 'export const publicPage = true;',
    ...overrides
  };
  return async (input: string | URL | { url: string }) => {
    const url = new URL(
      typeof input === 'string' || input instanceof URL ? input : input.url
    );
    return new Response(documents[url.pathname] ?? '', {
      status: documents[url.pathname] ? 200 : 404,
      headers: {
        'content-type': url.pathname === '/en' ? 'text/html' : 'text/plain'
      }
    });
  };
}

describe('built public acceptance', () => {
  it('counts literal bootstrap imports relative to the current page without double counting', async () => {
    const request = transport();
    const document = await (await request('https://example.test/en')).text();
    const fetch = transport({
      '/en': document.replace(
        '</body>',
        '<script>Promise.all([import("./public.js"),import("./public.js")]);</script></body>'
      )
    });
    const receipt = await verifyPublicSite(configuration, {
      origin: 'https://example.test',
      fetch
    });
    expect(receipt[0].scriptBytes).toBe(31);
  });
  it('enforces a budget on bootstrap-only entries', async () => {
    const request = transport();
    const document = await (await request('https://example.test/en')).text();
    const fetch = transport({
      '/en': document
        .replace('<link rel="modulepreload" href="/public.js">', '')
        .replace('</body>', '<script>import("./public.js")</script></body>')
    });
    await expect(
      verifyPublicSite(
        {
          ...configuration,
          routes: [{ ...configuration.routes[0], maxScriptBytes: 1 }]
        },
        { origin: 'https://example.test', fetch }
      )
    ).rejects.toThrow('budget');
  });
  it('counts decoded same-origin declared assets and public data', async () => {
    expect(
      await verifyPublicSite(configuration, {
        origin: 'https://example.test',
        fetch: transport()
      })
    ).toEqual([
      { path: '/en', dataBytes: 26, scriptBytes: 31, styleBytes: 17 }
    ]);
  });
  it('rejects private keys in devalue payloads', async () => {
    await expect(
      verifyPublicSite(configuration, {
        origin: 'https://example.test',
        fetch: transport({ '/en/__data.json': '[{"editorTheme":1},"private"]' })
      })
    ).rejects.toThrow('private field');
  });
  it('rejects editor CSS in anonymous delivery', async () => {
    await expect(
      verifyPublicSite(configuration, {
        origin: 'https://example.test',
        fetch: transport({
          '/public.css': 'body:has(.inline-editor-toolbar){color:red}'
        })
      })
    ).rejects.toThrow('edit-only asset');
  });
  it('enforces the selected route budget', async () => {
    await expect(
      verifyPublicSite(
        {
          ...configuration,
          routes: [{ ...configuration.routes[0], maxStyleBytes: 1 }]
        },
        { origin: 'https://example.test', fetch: transport() }
      )
    ).rejects.toThrow('budget');
  });
  it('does not follow off-origin assets', async () => {
    await expect(
      verifyPublicSite(configuration, {
        origin: 'https://example.test',
        fetch: transport({
          '/public.js': 'x',
          '/en':
            '<html lang="en"><title>A</title><meta name="description" content="B"><link rel="canonical" href="/en"><link rel="alternate" hreflang="en" href="/en"><link rel="alternate" hreflang="pl" href="/pl"><h1>A</h1><script src="https://other.test/private.js"></script></html>'
        })
      })
    ).rejects.toThrow('another origin');
  });
  it('requires server-rendered content and indexable metadata', async () => {
    const missingHeading = transport({
      '/en': '<html lang="en"><title>A</title></html>'
    });
    await expect(
      verifyPublicSite(configuration, {
        origin: 'https://example.test',
        fetch: missingHeading
      })
    ).rejects.toThrow('server-rendered h1');
  });
});
