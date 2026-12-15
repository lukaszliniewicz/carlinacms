import { describe, expect, it } from 'vitest';
import {
  validateStructuredContent,
  type StructuredContentPayload
} from '@carlinacms/core/editable-surfaces';
import {
  editorIssuesFromResponse,
  mergeEditorIssues,
  noEditorIssues,
  pairEditorIssues,
  placeIssues,
  refusalIssues,
  structuredFieldAnchor,
  structuredSurfaceAnchor,
  withFieldLabel
} from '@carlinacms/sveltekit/editor/editor-issues';
import {
  translateDefaultLabel,
  translateServerText
} from '../../packages/cms-sveltekit/src/i18n/server-text';
import { northstarSiteModule } from '../../apps/reference-site/src/lib/site/module';
import { featureStructuredContent } from '../../apps/reference-site/src/lib/site/features';

const surface = northstarSiteModule.editableSurfaces[0];
const labelPath = 'structuredContent.surfaces.fixture.values.label';

describe('editor issues from a refused save', () => {
  it('reads draft field errors, publication blockers and structured issues', () => {
    const issues = editorIssuesFromResponse({
      success: false,
      message: 'Publishing is blocked until the listed issues are resolved.',
      fieldErrors: { introduction: ['An introduction is required.'] },
      validation: {
        errors: [
          'A page heading is required.',
          'Mark the translation reviewed before publishing.'
        ],
        warnings: ['Add a meta description.'],
        fieldErrors: { h1: ['A page heading is required.'] }
      },
      structuredContentIssues: [
        {
          severity: 'error',
          code: 'field_too_long',
          path: labelPath,
          message: 'Label is too long.'
        },
        {
          severity: 'warning',
          code: 'shared_field_diverged',
          path: labelPath,
          message: 'The shared label differs from the source.'
        }
      ]
    });

    expect(issues.fields).toEqual({
      introduction: ['An introduction is required.'],
      h1: ['A page heading is required.']
    });
    expect(issues.blockers).toEqual([
      { message: 'An introduction is required.', target: 'introduction' },
      { message: 'A page heading is required.', target: 'h1' },
      { message: 'Mark the translation reviewed before publishing.' },
      {
        message: 'Label is too long.',
        target: labelPath,
        code: 'content.field_too_long'
      }
    ]);
    expect(issues.structured).toHaveLength(2);
    expect(issues.warnings).toEqual(['Add a meta description.']);
  });

  it('finds nothing in bodies without issues or with malformed issues', () => {
    expect(editorIssuesFromResponse(null)).toBe(noEditorIssues);
    expect(
      editorIssuesFromResponse({ success: false, message: 'Not found.' })
    ).toEqual(noEditorIssues);
    expect(
      editorIssuesFromResponse({
        fieldErrors: { h1: 'not a list', introduction: [42, ' '] },
        validation: { errors: 'not a list' },
        structuredContentIssues: [{ path: 1 }, { path: 'x', message: 'y' }]
      })
    ).toEqual(noEditorIssues);
  });

  it('labels page-pair blockers with the page they belong to', () => {
    const issues = pairEditorIssues({
      fieldErrors: {
        source: { h1: ['A page heading is required.'] },
        target: {}
      },
      validation: {
        source: { errors: [], warnings: [], fieldErrors: {} },
        target: {
          errors: ['Publish the source first.'],
          warnings: [],
          fieldErrors: {}
        }
      }
    });

    expect(issues.blockers).toEqual([
      { message: 'A page heading is required.', target: 'h1', side: 'source' },
      { message: 'Publish the source first.', side: 'target' }
    ]);
    expect(issues.fields).toEqual({});
  });

  it('merges draft and publication issues without repeating an entry', () => {
    const draft = editorIssuesFromResponse({
      fieldErrors: { h1: ['A page heading is required.'] }
    });
    const publish = editorIssuesFromResponse({
      validation: {
        errors: ['A page heading is required.', 'Body headings must use H2.'],
        warnings: [],
        fieldErrors: {
          h1: ['A page heading is required.'],
          bodyHtml: ['Body headings must use H2.']
        }
      }
    });

    const merged = mergeEditorIssues(draft, publish);
    expect(merged.fields).toEqual({
      h1: ['A page heading is required.'],
      bodyHtml: ['Body headings must use H2.']
    });
    expect(merged.blockers).toEqual([
      { message: 'A page heading is required.', target: 'h1' },
      { message: 'Body headings must use H2.', target: 'bodyHtml' }
    ]);
    expect(mergeEditorIssues(noEditorIssues, publish)).toBe(publish);
    expect(mergeEditorIssues(draft, noEditorIssues)).toBe(draft);
  });
});

describe('coded issues from a refused save', () => {
  const codedBody = {
    success: false,
    message: 'Review the highlighted fields.',
    code: 'page.review_fields',
    fieldErrors: { h1: ['Too big: expected string to have <=255 characters'] },
    codedFieldErrors: {
      h1: [
        {
          code: 'page.field_too_long',
          params: {
            field: 'h1',
            label: 'Page heading',
            count: 255,
            maximum: 255
          },
          message: 'Too big: expected string to have <=255 characters'
        }
      ]
    },
    validation: {
      errors: [
        'The hero image needs localized alt text or must be marked decorative.'
      ],
      codedErrors: [
        {
          code: 'page.hero_alt_missing',
          message:
            'The hero image needs localized alt text or must be marked decorative.'
        }
      ],
      warnings: ['Add a focused SEO title; the page H1 will be used for now.'],
      codedWarnings: [
        {
          code: 'page.seo_title_warning',
          message: 'Add a focused SEO title; the page H1 will be used for now.'
        }
      ],
      fieldErrors: {
        heroAlt: [
          'The hero image needs localized alt text or must be marked decorative.'
        ]
      },
      codedFieldErrors: {
        heroAlt: [
          {
            code: 'page.hero_alt_missing',
            message:
              'The hero image needs localized alt text or must be marked decorative.'
          }
        ]
      }
    }
  };

  it('carries codes and params into blockers, coded fields and warnings', () => {
    const issues = editorIssuesFromResponse(codedBody);

    // The string lists existing readers use are unchanged.
    expect(issues.fields).toEqual({
      h1: ['Too big: expected string to have <=255 characters'],
      heroAlt: [
        'The hero image needs localized alt text or must be marked decorative.'
      ]
    });
    expect(issues.warnings).toEqual([
      'Add a focused SEO title; the page H1 will be used for now.'
    ]);
    expect(issues.blockers).toEqual([
      {
        message: 'Too big: expected string to have <=255 characters',
        target: 'h1',
        code: 'page.field_too_long',
        params: { field: 'h1', label: 'Page heading', count: 255, maximum: 255 }
      },
      {
        message:
          'The hero image needs localized alt text or must be marked decorative.',
        target: 'heroAlt',
        code: 'page.hero_alt_missing'
      }
    ]);
    expect(issues.codedFields.h1?.[0]?.code).toBe('page.field_too_long');
    expect(issues.codedWarnings).toEqual([
      {
        code: 'page.seo_title_warning',
        message: 'Add a focused SEO title; the page H1 will be used for now.'
      }
    ]);
  });

  it('shows the Polish wording end to end, field label included', () => {
    const issues = editorIssuesFromResponse(codedBody);
    const shown = issues.codedFields.h1!.map((issue) =>
      translateServerText(
        withFieldLabel(issue, (code, label) =>
          translateDefaultLabel(code, label, 'pl')
        ),
        'pl'
      )
    );

    expect(shown).toEqual(['Wpisz co najwyżej 255 znaków: Nagłówek strony.']);
    expect(translateServerText(issues.codedWarnings[0]!, 'pl')).toBe(
      'Dodaj trafny tytuł w wynikach wyszukiwania. Na razie używany będzie nagłówek strony.'
    );
  });

  it('keeps coded draft field errors with the draft on a refused save', () => {
    const refusal = refusalIssues(codedBody, false);

    expect(refusal.draft.codedFields.h1?.[0]?.code).toBe('page.field_too_long');
    expect(refusal.draft.blockers[0]?.code).toBe('page.field_too_long');
  });

  it('merges coded draft and publication issues without repeating them', () => {
    const draft = editorIssuesFromResponse({
      codedFieldErrors: {
        h1: [
          {
            code: 'page.field_too_long',
            params: { field: 'h1', label: 'Page heading', count: 255 },
            message: 'Too big.'
          }
        ]
      },
      fieldErrors: { h1: ['Too big.'] }
    });
    const publish = editorIssuesFromResponse({
      validation: {
        errors: ['Too big.'],
        codedErrors: [
          {
            code: 'page.field_too_long',
            params: { field: 'h1', label: 'Page heading', count: 255 },
            message: 'Too big.'
          }
        ],
        warnings: [],
        codedWarnings: [],
        fieldErrors: { h1: ['Too big.'] },
        codedFieldErrors: {
          h1: [
            {
              code: 'page.field_too_long',
              params: { field: 'h1', label: 'Page heading', count: 255 },
              message: 'Too big.'
            }
          ]
        }
      }
    });

    const merged = mergeEditorIssues(draft, publish);
    expect(merged.blockers).toHaveLength(1);
    expect(merged.codedFields.h1).toHaveLength(1);
  });
});

describe('what resolves each issue of a refused save', () => {
  const structuredIssue = {
    severity: 'error',
    code: 'required_field_missing',
    path: labelPath,
    message: 'Promo label is required.'
  };

  it('files field errors that stopped a publish attempt as draft errors', () => {
    // The draft schema refused the request before any publication check ran,
    // so the next accepted save resolves them and earlier blockers stay.
    const refusal = refusalIssues(
      { fieldErrors: { h1: ['A page heading is required.'] } },
      true
    );
    expect(refusal.draft.blockers).toEqual([
      { message: 'A page heading is required.', target: 'h1' }
    ]);
    expect(refusal.publish).toBeNull();
  });

  it('files publication checks and publish-mode structured issues as blockers', () => {
    const refusal = refusalIssues(
      {
        validation: {
          errors: ['Body headings must use H2.'],
          warnings: ['Add a focused SEO title.'],
          fieldErrors: { bodyHtml: ['Body headings must use H2.'] }
        }
      },
      true
    );
    expect(refusal.draft).toBe(noEditorIssues);
    expect(refusal.publish?.blockers).toEqual([
      { message: 'Body headings must use H2.', target: 'bodyHtml' }
    ]);
    expect(refusal.publish?.warnings).toEqual(['Add a focused SEO title.']);

    const structured = refusalIssues(
      { structuredContentIssues: [structuredIssue] },
      true
    );
    expect(structured.draft).toBe(noEditorIssues);
    expect(structured.publish?.structured).toEqual([structuredIssue]);
  });

  it('keeps structured issues of a refused draft save with the draft', () => {
    const refusal = refusalIssues(
      { structuredContentIssues: [structuredIssue] },
      false
    );
    expect(refusal.draft.structured).toEqual([structuredIssue]);
    expect(refusal.publish).toBeNull();
  });

  it('splits page-pair refusals the same way, labelled by page', () => {
    const refusal = refusalIssues(
      {
        fieldErrors: { target: { h1: ['A page heading is required.'] } },
        validation: {
          source: { errors: ['Body headings must use H2.'] }
        }
      },
      true,
      true
    );
    expect(refusal.draft.blockers).toEqual([
      { message: 'A page heading is required.', target: 'h1', side: 'target' }
    ]);
    expect(refusal.publish?.blockers).toEqual([
      { message: 'Body headings must use H2.', side: 'source' }
    ]);
  });

  it('returns nothing to show for a refusal without issues', () => {
    expect(refusalIssues({ message: 'Forbidden.' }, true)).toEqual({
      draft: noEditorIssues,
      publish: null
    });
  });
});

describe('structured issue placement', () => {
  it('places real validation issues at the field and collection item they name', () => {
    const content = featureStructuredContent('en');
    const broken = structuredClone(content) as StructuredContentPayload;
    const values = broken.surfaces[surface.id].values as {
      label: string;
      cards: { id: string; title: string }[];
    };
    values.label = 'x'.repeat(200);
    values.cards[1].title = 'y'.repeat(200);
    const { issues } = validateStructuredContent(broken, [surface], {
      contentTypeId: 'page',
      pageKind: 'feature-overview',
      mode: 'draft',
      actorRole: 'admin',
      current: broken
    });
    const labelAnchor = structuredFieldAnchor(surface.id, 'label');
    const titleAnchor = structuredFieldAnchor(surface.id, 'title', {
      collectionPath: 'cards',
      itemId: values.cards[1].id
    });

    const { placed, unplaced } = placeIssues(issues, [
      structuredSurfaceAnchor(surface.id),
      labelAnchor,
      structuredFieldAnchor(surface.id, 'cards'),
      titleAnchor
    ]);

    expect(issues.length).toBeGreaterThanOrEqual(2);
    expect(unplaced).toEqual([]);
    expect(placed.get(labelAnchor)?.map((issue) => issue.code)).toEqual([
      'field_too_long'
    ]);
    expect(placed.get(titleAnchor)?.map((issue) => issue.code)).toEqual([
      'field_too_long'
    ]);
  });

  it('prefers the most specific anchor and leaves other surfaces unplaced', () => {
    const surfaceAnchor = 'structuredContent.surfaces.a';
    const links = `${surfaceAnchor}.values.links`;
    const href = `${links}[one].href`;
    const issues = [
      { path: `${href}` },
      { path: `${links}[0].id` },
      { path: `${surfaceAnchor}.visibility.links` },
      { path: 'structuredContent.surfaces.ab.values.x' },
      { path: 'structuredContent' }
    ];

    const { placed, unplaced } = placeIssues(issues, [
      surfaceAnchor,
      links,
      href
    ]);

    expect(placed.get(href)).toEqual([{ path: href }]);
    expect(placed.get(links)).toEqual([{ path: `${links}[0].id` }]);
    expect(placed.get(surfaceAnchor)).toEqual([
      { path: `${surfaceAnchor}.visibility.links` }
    ]);
    expect(unplaced).toEqual([
      { path: 'structuredContent.surfaces.ab.values.x' },
      { path: 'structuredContent' }
    ]);
  });
});
