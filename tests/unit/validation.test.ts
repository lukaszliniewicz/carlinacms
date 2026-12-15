import { describe, expect, it } from 'vitest';
import {
  codedFieldErrors,
  pageDraftSchema,
  pageFieldLabels,
  validateForPublish
} from '@carlinacms/sveltekit/server/content/validation';
import { pageServerText } from '../../packages/cms-sveltekit/src/i18n/server/page.text';
import {
  richTextMediaIds,
  richTextMediaReferences,
  validateRichTextMediaReferences
} from '@carlinacms/sveltekit/server/content/media-references';

const draft = {
  h1: 'Title',
  introduction: 'Introduction',
  bodyHtml: '<h2>Section</h2><p>Text</p>',
  heroVariant: 'split' as const,
  heroAlt: '',
  heroDecorative: false,
  heroFocalX: 50,
  heroFocalY: 50,
  seoTitle: '',
  metaDescription: '',
  socialTitle: '',
  socialDescription: '',
  socialImageAlt: '',
  excludeFromSearch: false,
  lockVersion: 1
};

describe('publishing validation', () => {
  it('accepts only supported hero layouts', () => {
    expect(
      pageDraftSchema.safeParse({ ...draft, heroVariant: 'overlay' }).success
    ).toBe(true);
    expect(
      pageDraftSchema.safeParse({ ...draft, heroVariant: 'floating-card' })
        .success
    ).toBe(false);
  });

  it('sanitizes active HTML and normalizes text', () => {
    const parsed = pageDraftSchema.parse({
      ...draft,
      bodyHtml: '<script>alert(1)</script><p>Café</p>'
    });
    expect(parsed.bodyHtml).not.toContain('script');
    expect(parsed.bodyHtml).toContain('Café');
  });

  it('preserves safe reusable highlights, quote cards and gallery metadata', () => {
    const bodyHtml =
      '<aside class="content-highlight accent-blue" data-content-block="highlight" data-accent="blue" data-heading="Welcome" onclick="alert(1)"><h2>Welcome</h2><p>Text</p></aside><figure class="quote-card accent-yellow" data-content-block="quote" data-quote="Peace"><blockquote><p>Peace</p></blockquote></figure><section class="content-gallery" data-content-block="gallery" aria-label="Photos"><figure data-media-id="asset-1" data-more="+2"><a href="/media/asset-1" data-lightbox-item="true" data-lightbox-caption="Gathering"><img src="/media/asset-1" alt="A gathering" style="object-position:40% 60%"></a></figure></section>';
    const parsed = pageDraftSchema.parse({ ...draft, bodyHtml });
    expect(parsed.bodyHtml).toContain('content-highlight accent-blue');
    expect(parsed.bodyHtml).toContain('quote-card accent-yellow');
    expect(parsed.bodyHtml).toContain('data-lightbox-item="true"');
    expect(parsed.bodyHtml).toContain('object-position:40% 60%');
    expect(parsed.bodyHtml).not.toContain('onclick');
  });

  it('preserves a managed Team block but removes active attributes', () => {
    const bodyHtml =
      '<section class="dynamic-content-block content-block-team" data-content-block="team" data-label="Team directory" onclick="alert(1)"><strong>Team directory</strong><p>Managed page section</p></section>';
    const parsed = pageDraftSchema.parse({ ...draft, bodyHtml });
    expect(parsed.bodyHtml).toContain(
      'dynamic-content-block content-block-team'
    );
    expect(parsed.bodyHtml).toContain('data-content-block="team"');
    expect(parsed.bodyHtml).toContain('data-label="Team directory"');
    expect(parsed.bodyHtml).not.toContain('onclick');
  });

  it('preserves semantic tables while removing unsafe cell attributes', () => {
    const bodyHtml =
      '<table data-block-id="table-1"><tbody><tr><th colspan="2" onclick="alert(1)"><p>Heading</p></th></tr><tr><td rowspan="2"><p>Value</p></td><td><p>Other</p></td></tr></tbody></table>';
    const parsed = pageDraftSchema.parse({ ...draft, bodyHtml });
    expect(parsed.bodyHtml).toContain('<table data-block-id="table-1">');
    expect(parsed.bodyHtml).toContain('colspan="2"');
    expect(parsed.bodyHtml).toContain('rowspan="2"');
    expect(parsed.bodyHtml).not.toContain('onclick');
  });

  it('blocks H1 in the body and missing image alternatives', async () => {
    const result = await validateForPublish({
      ...draft,
      bodyHtml: '<h1>Wrong</h1>',
      hero: '/hero.jpg',
      socialImage: '/social.jpg'
    });
    expect(result.errors.join(' ')).toMatch(/H1/);
    expect(result.errors.join(' ')).toMatch(/hero image/i);
    expect(result.errors.join(' ')).toMatch(/social image/i);
  });

  it('names the page field each publication blocker belongs to', async () => {
    const result = await validateForPublish({
      ...draft,
      h1: ' ',
      bodyHtml: '<h3>Orphan</h3><a href="javascript:alert(1)">x</a>',
      hero: '/media/hero',
      socialImage: '/media/social/social.jpg'
    });
    expect(result.fieldErrors).toEqual({
      h1: ['A page heading is required.'],
      bodyHtml: [
        'An H3 must follow an H2 section.',
        'Malformed link: javascript:alert(1)'
      ],
      heroAlt: [
        'The hero image needs localized alt text or must be marked decorative.'
      ],
      socialImageAlt: ['The social image needs localized alt text.']
    });
    // Every field message is also listed, so existing consumers keep working.
    expect(result.errors).toEqual(
      expect.arrayContaining(Object.values(result.fieldErrors).flat())
    );
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('codes every publication blocker and warning beside its string', async () => {
    const result = await validateForPublish({
      ...draft,
      h1: ' ',
      bodyHtml: '<h3>Orphan</h3><a href="javascript:alert(1)">x</a>',
      hero: '/media/hero',
      socialImage: '/media/social/social.jpg'
    });

    expect(result.codedFieldErrors.h1).toEqual([
      { code: 'page.heading_required', message: 'A page heading is required.' }
    ]);
    expect(result.codedFieldErrors.bodyHtml).toEqual([
      {
        code: 'page.body_heading_order',
        message: 'An H3 must follow an H2 section.'
      },
      {
        code: 'page.link_malformed',
        params: { href: 'javascript:alert(1)' },
        message: 'Malformed link: javascript:alert(1)'
      }
    ]);
    expect(result.codedFieldErrors.heroAlt?.[0]?.code).toBe(
      'page.hero_alt_missing'
    );
    expect(result.codedFieldErrors.socialImageAlt?.[0]?.code).toBe(
      'page.social_alt_missing'
    );
    expect(result.codedErrors.map((entry) => entry.message)).toEqual(
      result.errors
    );
    expect(result.codedWarnings.map((entry) => entry.code)).toEqual([
      'page.seo_title_warning',
      'page.meta_description_warning'
    ]);
    expect(result.codedWarnings.map((entry) => entry.message)).toEqual(
      result.warnings
    );
  });

  it('codes flattened draft-schema errors with field labels and bounds', () => {
    const parsed = pageDraftSchema.safeParse({
      ...draft,
      h1: 'x'.repeat(256),
      heroVariant: 'floating-card',
      heroFocalX: -1
    });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;

    const coded = codedFieldErrors(parsed.error);
    expect(coded.h1).toEqual([
      expect.objectContaining({
        code: 'page.field_too_long',
        params: {
          field: 'h1',
          label: 'Page heading',
          count: 255,
          maximum: 255
        }
      })
    ]);
    expect(coded.heroVariant).toEqual([
      expect.objectContaining({
        code: 'page.field_invalid_value',
        params: { field: 'heroVariant', label: 'Hero image layout' }
      })
    ]);
    expect(coded.heroFocalX).toEqual([
      expect.objectContaining({
        code: 'page.field_below_minimum',
        params: {
          field: 'heroFocalX',
          label: 'Hero image focal point',
          minimum: 0
        }
      })
    ]);
    // The strings existing readers use are untouched by the coded form.
    expect(Object.keys(parsed.error.flatten().fieldErrors).sort()).toEqual(
      Object.keys(coded).sort()
    );
  });

  it('keeps producer field labels in step with the page catalogue', () => {
    for (const [key, label] of Object.entries(pageFieldLabels)) {
      const catalogue: Readonly<Record<string, unknown>> = pageServerText.en;
      expect(catalogue[`page.field.${key}`], key).toBe(label);
    }
  });

  it('reports no field errors for a publishable page', async () => {
    const result = await validateForPublish(draft);
    expect(result.errors).toEqual([]);
    expect(result.fieldErrors).toEqual({});
  });

  it('preserves editable Mermaid source and accessibility metadata', () => {
    const bodyHtml =
      '<figure class="content-diagram" data-content-block="mermaid" data-block-id="diagram-1" data-diagram-title="Request flow" data-diagram-description="A request moves from client to server." onclick="alert(1)"><pre class="content-diagram-source"><code>flowchart LR\n  Client --&gt; Server</code></pre><figcaption>Request lifecycle</figcaption><svg><script>alert(1)</script></svg></figure>';
    const parsed = pageDraftSchema.parse({ ...draft, bodyHtml });
    expect(parsed.bodyHtml).toContain('class="content-diagram"');
    expect(parsed.bodyHtml).toContain('data-diagram-title="Request flow"');
    expect(parsed.bodyHtml).toContain(
      'data-diagram-description="A request moves from client to server."'
    );
    expect(parsed.bodyHtml).toContain('class="content-diagram-source"');
    expect(parsed.bodyHtml).toContain('Client --&gt; Server');
    expect(parsed.bodyHtml).not.toContain('onclick');
    expect(parsed.bodyHtml).not.toContain('<svg');
  });

  it('requires accessible labels and localized WebVTT tracks for video', async () => {
    const missing = await validateForPublish({
      ...draft,
      bodyHtml: '<video src="/media/video-1"></video>'
    });
    expect(missing.errors.join(' ')).toMatch(/accessible label/i);
    expect(missing.errors.join(' ')).toMatch(/WebVTT/i);

    const valid = await validateForPublish({
      ...draft,
      bodyHtml:
        '<video src="/media/video-1" aria-label="Workflow preview"><track kind="captions" src="/media/captions-1" srclang="en" label="English captions"></video>'
    });
    expect(valid.errors).toEqual([]);

    const blankLabels = await validateForPublish({
      ...draft,
      bodyHtml:
        '<video src="/media/video-1" aria-label="   "><track kind="captions" src="/media/captions-1" srclang="en" label=" "></video>'
    });
    expect(blankLabels.errors.join(' ')).toMatch(/accessible label/i);
    expect(blankLabels.errors.join(' ')).toMatch(/localized label/i);
  });

  it('requires image alt attributes and rejects an H3 before its H2', async () => {
    const result = await validateForPublish({
      ...draft,
      bodyHtml:
        '<h3>Premature detail</h3><h2>Section</h2><img src="/media/image-1">'
    });
    expect(result.errors.join(' ')).toMatch(/H3 must follow an H2/i);
    expect(result.errors.join(' ')).toMatch(/alt attribute/i);

    expect(
      (
        await validateForPublish({
          ...draft,
          bodyHtml:
            '<h2>Section</h2><h3>Detail</h3><img src="/media/image-1" alt="">'
        })
      ).errors
    ).toEqual([]);
  });

  it('validates Mermaid syntax, accessibility, and implementation-owned configuration', async () => {
    const valid = await validateForPublish({
      ...draft,
      bodyHtml:
        '<h2>Flow</h2><figure class="content-diagram" data-content-block="mermaid" data-block-id="diagram-1" data-diagram-title="Request flow" data-diagram-description="A request moves from client to server."><pre class="content-diagram-source"><code>flowchart LR\n  Client --&gt; Server</code></pre><figcaption>Request lifecycle</figcaption></figure>'
    });
    expect(valid.errors).toEqual([]);

    const inaccessible = await validateForPublish({
      ...draft,
      bodyHtml:
        '<figure class="content-diagram" data-content-block="mermaid" data-diagram-title="" data-diagram-description=""><pre class="content-diagram-source"><code>flowchart LR\n  A --&gt; B</code></pre></figure>'
    });
    expect(inaccessible.errors.join(' ')).toMatch(/accessible title/i);

    const configured = await validateForPublish({
      ...draft,
      bodyHtml:
        '<figure class="content-diagram" data-content-block="mermaid" data-diagram-title="Flow" data-diagram-description="A to B"><pre class="content-diagram-source"><code>%%{init: {}}%%\nflowchart LR\n  A --&gt; B</code></pre></figure>'
    });
    expect(configured.errors.join(' ')).toMatch(/configuration directives/i);

    const invalid = await validateForPublish({
      ...draft,
      bodyHtml:
        '<figure class="content-diagram" data-content-block="mermaid" data-diagram-title="Flow" data-diagram-description="A broken flow"><pre class="content-diagram-source"><code>flowchart LR\n  A --&gt;</code></pre></figure>'
    });
    expect(invalid.errors.join(' ')).toMatch(/Mermaid diagram/i);
  });

  it('classifies rich-text media, posters, and captions by MIME role', () => {
    const references = richTextMediaReferences(
      '<a href="/media/video-1" data-lightbox-kind="video" ' +
        'data-lightbox-captions-src="/media/captions-1">' +
        '<video src="/media/video-1" poster="/media/poster-1">' +
        '<source src="/media/video-2" type="video/webm">' +
        '<track kind="captions" src="/media/captions-1"></video></a>'
    );
    expect(richTextMediaIds(references)).toEqual([
      'video-1',
      'captions-1',
      'poster-1',
      'video-2'
    ]);
    expect(
      validateRichTextMediaReferences(references, [
        { id: 'video-1', mimeType: 'video/mp4' },
        { id: 'captions-1', mimeType: 'text/vtt' },
        { id: 'poster-1', mimeType: 'image/png' },
        { id: 'video-2', mimeType: 'video/webm' }
      ])
    ).toEqual({ ok: true });
    expect(
      validateRichTextMediaReferences(references, [
        { id: 'video-1', mimeType: 'image/png' },
        { id: 'captions-1', mimeType: 'text/vtt' },
        { id: 'poster-1', mimeType: 'image/png' },
        { id: 'video-2', mimeType: 'video/webm' }
      ])
    ).toMatchObject({
      ok: false,
      reference: { mediaId: 'video-1', kind: 'video' }
    });
  });

  it('provides actionable SEO warnings rather than hard length errors', async () => {
    const result = await validateForPublish(draft);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toHaveLength(2);
  });
});
