import { afterEach, describe, expect, it, vi } from 'vitest';
import { getConfiguredSiteDefinition } from '@carlinacms/core/application-context';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { topLevelElements } from '@carlinacms/core/block-markup';
import {
  publishPagePairBodySchema,
  publishPagePairInputSchema,
  updatePagePairBodySchema,
  updatePagePairInputSchema
} from '@carlinacms/sveltekit/server/api/contracts';
import {
  cleanSubmittedRichText,
  markupRefusal,
  markupWarnings
} from '@carlinacms/sveltekit/server/content/removed-markup';
import { sanitizeStoredRichText } from '@carlinacms/sveltekit/server/content/sanitize';
import {
  reportSeededMarkup,
  seededMarkupProblems
} from '@carlinacms/sveltekit/server/content/seed-markup';
import { pagePairOperationInput } from '@carlinacms/sveltekit/server/operations/page-operations';
import { translateServerText } from '@carlinacms/sveltekit/i18n/server-text';

const card = (index: number) =>
  `<section class="card"><h3>Card ${index}</h3><p>Text ${index}</p></section>`;
const layout = `<div class="cards" data-block-id="x">${[1, 2, 3, 4, 5, 6].map(card).join('')}</div>`;
const paragraph = '<p data-block-id="p">Opening words</p>';
const page = paragraph + layout;

const tags = (html: string) =>
  topLevelElements(html).map(({ tagName }) => tagName);

afterEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
});

describe('cleaning a submitted body', () => {
  it('keeps the layout of a block the save leaves alone', () => {
    const result = cleanSubmittedRichText(
      page.replace('Opening', 'Changed'),
      page
    );
    expect(result.removed).toEqual([]);
    expect(result.html).toBe(page.replace('Opening', 'Changed'));
  });

  it('keeps it wherever the block moves to, and in a copy with its own id', () => {
    const copy = layout.replace('"x"', '"copy"');
    expect(cleanSubmittedRichText(layout + paragraph + copy, page)).toEqual({
      html: layout + paragraph + copy,
      removed: []
    });
  });

  it('names a stored block that falls apart once it is edited', () => {
    const result = cleanSubmittedRichText(
      page.replace('Text 2', 'New text'),
      page
    );
    expect(tags(result.html)).toEqual(['p', ...Array(6).fill('section')]);
    expect(result.removed).toEqual([
      {
        blockId: 'x',
        excerpt: expect.stringMatching(/^Card 1/u),
        markup: ['<div>', 'class="cards"', 'class="card"'],
        dissolved: true,
        confirm: true
      }
    ]);
  });

  it('asks nothing for new content, but still reports what went', () => {
    const { removed } = cleanSubmittedRichText(layout);
    expect(removed).toMatchObject([{ dissolved: true, confirm: false }]);
  });

  it('notices a stored block that was flattened before it was submitted', () => {
    const flattened = layout.replace(/<\/?(?:div|section)[^>]*>/gu, '');
    expect(
      cleanSubmittedRichText(paragraph + flattened, page).removed
    ).toMatchObject([{ blockId: 'x', dissolved: true, confirm: true }]);
  });

  it('refuses to lose a layout that arrives without its id', () => {
    const { removed } = cleanSubmittedRichText(
      page.replace(' data-block-id="x"', '').replace('Text 2', 'New text'),
      page
    );
    expect(removed).toMatchObject([{ dissolved: true, confirm: true }]);
  });

  it('does not take new content for a stored block that is still there', () => {
    const added = '<div class="cards"><p>Something new</p></div>';
    expect(cleanSubmittedRichText(page + added, page).removed).toMatchObject([
      { dissolved: true, confirm: false }
    ]);
  });

  it('only warns when a block without an id loses a class', () => {
    const stored = '<p>Intro</p><p class="lead">See it</p>';
    const submitted =
      '<p data-block-id="1">Intro!</p><p data-block-id="2">See it</p>';
    expect(cleanSubmittedRichText(submitted, stored).removed).toMatchObject([
      { markup: ['class="lead"'], dissolved: false, confirm: false }
    ]);
  });

  it('reads the line endings a browser form sends as they were stored', () => {
    const stored = layout.replaceAll('<section', '\n  <section');
    expect(
      cleanSubmittedRichText(stored.replaceAll('\n', '\r\n'), stored)
    ).toEqual({ html: stored, removed: [] });
  });

  it('keeps what follows an element it drops', () => {
    const { html, removed } = cleanSubmittedRichText(
      `${paragraph}<iframe src="https://example.org/a" /><h2 data-block-id="h">Next</h2>`
    );
    expect(html).toBe(`${paragraph}<h2 data-block-id="h">Next</h2>`);
    expect(removed).toMatchObject([{ markup: ['<iframe>', 'src'] }]);
  });

  it('notices a style or link relation that goes from an attribute that stays', () => {
    const stored =
      '<p data-block-id="p"><a href="https://x.test" rel="nofollow noopener">x</a>' +
      '<img src="/media/1" alt="" style="object-position: 50% 50%; width: 9px;" /></p>';
    expect(cleanSubmittedRichText(stored, stored).removed).toMatchObject([
      { markup: ['rel', 'style'], confirm: false }
    ]);
  });

  it('reports nothing for what the editor itself writes', () => {
    for (const block of [
      '<pre class="content-code-block" data-content-block="code" data-language="ts" data-block-id="c"><code class="language-ts">a &lt; b</code></pre>',
      '<p data-block-id="l"><a href="https://x.test" rel="noopener noreferrer">x</a></p>',
      '<figure class="content-media" data-content-block="media" data-media-id="1" data-block-id="m"><img src="/media/1" alt="" style="object-position:50% 50%"></figure>'
    ])
      expect(cleanSubmittedRichText(block).removed, block).toEqual([]);
  });

  describe('with a layout that holds one paragraph', () => {
    const wrapped = (id: string) =>
      `<div data-block-id="${id}"><p>Hello there</p></div>`;
    const flat = (id: string, extra = '') =>
      `<p data-block-id="${id}"${extra}>Hello there</p>`;
    const report = (submitted: string, stored: string) =>
      cleanSubmittedRichText(submitted, stored).removed;

    it('refuses to flatten it under the same id', () => {
      expect(report(flat('a'), wrapped('a'))).toMatchObject([
        { blockId: 'a', markup: ['<div>'], dissolved: true, confirm: true }
      ]);
    });

    it('refuses to flatten it under a new id that loses something else', () => {
      expect(report(flat('n', ' class="unknown"'), wrapped('a'))).toMatchObject(
        [{ markup: ['class="unknown"', '<div>'], confirm: true }]
      );
    });

    it('does not take a twin for the block that was flattened', () => {
      const stored = wrapped('a') + wrapped('b');
      const lost = [{ markup: ['<div>'], dissolved: true, confirm: true }];
      expect(report(flat('a') + wrapped('b'), stored)).toMatchObject(lost);
      expect(report(flat('a') + wrapped('n'), stored)).toMatchObject(lost);
      expect(report(flat('n') + wrapped('b'), stored)).toMatchObject(lost);
      expect(
        report(flat('q') + flat('n'), flat('q') + wrapped('a'))
      ).toMatchObject(lost);
    });

    it('lets twins be moved, renamed and deleted', () => {
      const plain = (html: string) =>
        html.replace(/ data-block-id="[^"]*"/gu, '');
      const stored = wrapped('a') + wrapped('b');
      expect(report(wrapped('b') + wrapped('a'), stored)).toEqual([]);
      expect(report(wrapped('n') + wrapped('m'), stored)).toEqual([]);
      expect(report(wrapped('b'), stored)).toEqual([]);
      expect(report(wrapped('n'), plain(stored))).toEqual([]);
    });
  });

  it('only warns when a block that loses a class also changes kind', () => {
    expect(
      cleanSubmittedRichText(
        '<h2 data-block-id="p">Opening words</h2>',
        '<p class="unknown" data-block-id="p">Opening words</p>'
      ).removed
    ).toMatchObject([
      { markup: ['class="unknown"'], dissolved: false, confirm: false }
    ]);
  });

  it('says nothing when a block is deleted on purpose', () => {
    expect(cleanSubmittedRichText(paragraph, page).removed).toEqual([]);
    // Without text, its pictures tell a deletion from a lost layout.
    const pictures =
      '<div class="wall" data-block-id="w"><img src="/media/1" alt="" /></div>';
    const stored = paragraph + pictures;
    expect(cleanSubmittedRichText(paragraph, stored).removed).toEqual([]);
    expect(
      cleanSubmittedRichText(
        `${paragraph}<img src="/media/1" alt="" />`,
        stored
      ).removed
    ).toMatchObject([{ blockId: 'w', dissolved: true, confirm: true }]);
  });

  it('reports a class an editor dropped before it submitted', () => {
    const stored = '<p class="lead" data-block-id="l">Hello</p>';
    expect(
      cleanSubmittedRichText('<p data-block-id="l">Hello you</p>', stored)
        .removed
    ).toMatchObject([
      { blockId: 'l', markup: ['class="lead"'], confirm: false }
    ]);
  });

  it('never lets scripts, unsafe addresses or unknown attributes through', () => {
    const unsafe =
      '<div class="cards" data-block-id="x" onclick="run()" style="color:red">' +
      '<a href="javascript:run()">Link</a><script>run()</script>' +
      '<iframe src="https://example.org"></iframe>' +
      '<img src="https://example.org/a.png" onerror="run()" alt=""></div>';
    // Even when the site already stores it, and even as a published version.
    for (const html of [
      cleanSubmittedRichText(unsafe).html,
      cleanSubmittedRichText(unsafe, unsafe).html,
      sanitizeStoredRichText(unsafe)
    ]) {
      expect(html).not.toMatch(
        /script|iframe|onclick|onerror|javascript|style|example\.org|run\(\)/u
      );
      expect(html).toContain('Link');
    }
    expect(cleanSubmittedRichText(unsafe, unsafe).removed[0].markup).toEqual(
      expect.arrayContaining(['<script>', '<iframe>', 'onclick', 'href'])
    );
  });
});

describe('markup a registered block declares', () => {
  it('survives a save, and only that markup does', async () => {
    const [block] = coreCmsModule.blocks!;
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [
        coreCmsModule,
        {
          id: 'fixture',
          label: 'Fixture',
          version: '1.0.0',
          engineVersion: `^${CMS_ENGINE_VERSION}`,
          blocks: [
            {
              ...block,
              id: 'fixture.cards',
              moduleId: 'fixture',
              kind: 'cards',
              palette: { kind: 'cards', category: 'Text' },
              markup: {
                tag: 'div',
                classes: ['cards'],
                tags: { div: {}, section: { classes: ['card'] } }
              }
            }
          ]
        }
      ]
    });
    const site = getConfiguredSiteDefinition();
    vi.resetModules();
    const context = await import('@carlinacms/core/application-context');
    context.configureCmsApplication({ site, registry });
    const { cleanSubmittedRichText: clean } =
      await import('@carlinacms/sveltekit/server/content/removed-markup');

    expect(clean(layout)).toEqual({ html: layout, removed: [] });
    expect(
      clean(layout.replace('"cards"', '"cards wide"')).removed
    ).toMatchObject([{ markup: ['class="wide"'], dissolved: false }]);
    expect(clean('<nav class="menu"><p>Text</p></nav>').html).toBe(
      '<p>Text</p>'
    );
  });
});

describe('the warning and the refusal', () => {
  const warnings = markupWarnings(
    cleanSubmittedRichText(page.replace('Text 2', 'New'), page).removed
  );

  it('codes each warning and names the block', () => {
    expect(warnings).toMatchObject([
      {
        code: 'page.block_taken_apart',
        blockId: 'x',
        needsAcknowledgement: true,
        params: { block: expect.stringMatching(/^Card 1/u) }
      }
    ]);
    expect(warnings[0].message).toContain('<div>');
  });

  it('refuses until the loss is acknowledged, and only for blocks on the page', () => {
    expect(markupRefusal(warnings, undefined)).toMatchObject({
      success: false,
      code: 'page.markup_removal_unacknowledged',
      removedMarkup: warnings
    });
    expect(markupRefusal(warnings, true)).toBeUndefined();
    expect(
      markupRefusal(
        markupWarnings(cleanSubmittedRichText(layout).removed),
        undefined
      )
    ).toBeUndefined();
  });

  it('speaks each interface language', () => {
    const texts = (['en', 'pl', 'de'] as const).map((language) =>
      translateServerText(warnings[0], language)
    );
    expect(new Set(texts).size).toBe(3);
    for (const text of texts) {
      expect(text).toContain('Card 1');
      expect(text).toContain('class="cards"');
    }
  });
});

describe('seeded markup', () => {
  const registry = { getEditableSurfacesFor: () => [] };
  const seeded = (bodyHtml: string) => [
    { locale: 'en', slug: 'about', kind: 'standard', bodyHtml }
  ];

  it('lists the blocks an edit would take apart, by page', () => {
    expect(seededMarkupProblems(seeded(page) as never, registry)).toEqual([
      expect.stringMatching(/^\/en\/about: The block “Card 1/u)
    ]);
  });

  it('prints nothing for a seed that survives an edit', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    reportSeededMarkup(seeded(paragraph) as never, registry);
    expect(warn).not.toHaveBeenCalled();
    reportSeededMarkup(seeded(page) as never, registry);
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe('acknowledging a loss for a page pair', () => {
  const draft = (id: string) => ({
    id,
    lockVersion: 1,
    h1: 'Title',
    introduction: 'Introduction',
    bodyHtml: page
  });
  const body = {
    source: draft('source'),
    target: draft('target'),
    acknowledgeRemovedMarkup: true
  };
  const call = { pageGroupId: 'group', idempotencyKey: 'pair-acknowledged-1' };

  it('reaches the operation through REST and MCP, for a save and a publish', () => {
    const intent = 'publish-both' as const;
    for (const parsed of [
      updatePagePairBodySchema.parse(body),
      updatePagePairInputSchema.parse({ ...body, ...call }),
      publishPagePairBodySchema.parse({ ...body, intent }),
      publishPagePairInputSchema.parse({ ...body, ...call, intent })
    ])
      expect(
        pagePairOperationInput({
          pageGroupId: 'group',
          source: { ...parsed.source },
          target: { ...parsed.target },
          intent,
          acknowledgeRemovedMarkup: parsed.acknowledgeRemovedMarkup
        })
      ).toMatchObject({ acknowledgeRemovedMarkup: true });
  });
});
