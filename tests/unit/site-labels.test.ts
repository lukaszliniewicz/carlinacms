// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { issueFieldLabel } from '@carlinacms/sveltekit/editor/editor-issues';
import { flushSync, mount, unmount } from 'svelte';
import { page } from '$app/state';
import {
  validateEditableSurfaceDefinition,
  type EditableSurfaceDefinition
} from '@carlinacms/core/editable-surfaces';
import { defineDataBlock } from '@carlinacms/core/data-blocks';
import StructuredSurfaceEditor from '@carlinacms/sveltekit/components/admin/StructuredSurfaceEditor.svelte';
import { dataBlockSummary } from '@carlinacms/sveltekit/editor/data-block-summary';
import { localizeSiteLabels } from '@carlinacms/sveltekit/i18n/site-labels';
import { northstarSiteModule } from '../../apps/reference-site/src/lib/site/module';
import { northstarCollections } from '../../apps/reference-site/src/lib/site/collections';
import { northstarCallToActionBlock } from '../../apps/reference-site/src/lib/site/blocks';

const valueOnly = {
  value: true,
  visibility: false,
  order: false,
  count: false
} as const;
const editorWritable = { read: 'public', write: 'editor' } as const;

const surface = Object.freeze({
  id: 'example.intro',
  moduleId: 'example',
  schemaVersion: 1,
  label: 'Introduction',
  labels: { de: 'Einleitung' },
  description: 'The words above the page content.',
  descriptions: { de: 'Der Text über dem Seiteninhalt.' },
  appliesTo: { contentTypeId: 'page' },
  agentGuidance: 'Preserve every stable card ID.',
  fields: [
    {
      path: 'heading',
      kind: 'text',
      label: 'Heading',
      labels: { de: 'Überschrift', pl: 'Nagłówek' },
      description: 'One short line.',
      descriptions: { de: 'Eine kurze Zeile.' },
      required: true,
      localization: 'localized',
      capabilities: valueOnly,
      permissions: editorWritable
    },
    {
      path: 'tone',
      kind: 'enum',
      label: 'Colour',
      labels: { de: 'Farbe' },
      options: [
        { value: 'accent', label: 'Bright', labels: { de: 'Kräftig' } },
        { value: 'quiet', label: 'Quiet' }
      ],
      localization: 'shared',
      capabilities: valueOnly,
      permissions: editorWritable
    },
    {
      path: 'cards',
      kind: 'collection',
      label: 'Cards',
      labels: { de: 'Karten' },
      itemLabel: 'Card',
      itemLabels: { de: 'Karte' },
      localization: 'localized',
      capabilities: { ...valueOnly, order: true, count: true },
      permissions: editorWritable,
      fields: [
        {
          path: 'title',
          kind: 'text',
          label: 'Title',
          labels: { de: 'Titel' },
          localization: 'localized',
          capabilities: valueOnly,
          permissions: editorWritable
        }
      ]
    }
  ]
}) as EditableSurfaceDefinition;

describe('site labels in the interface language', () => {
  it('replaces default wording where a translation exists', () => {
    const [german] = localizeSiteLabels([surface], 'de');
    expect(german!.label).toBe('Einleitung');
    expect(german!.description).toBe('Der Text über dem Seiteninhalt.');
    const [heading, tone, cards] = german!.fields;
    expect(heading!.label).toBe('Überschrift');
    expect(heading!.description).toBe('Eine kurze Zeile.');
    expect(tone!.label).toBe('Farbe');
    expect(
      tone!.kind === 'enum' && tone!.options.map((option) => option.label)
    ).toEqual(['Kräftig', 'Quiet']);
    expect(cards!.kind === 'collection' && cards!.itemLabel).toBe('Karte');
    expect(cards!.kind === 'collection' && cards!.fields[0]!.label).toBe(
      'Titel'
    );
  });

  it('falls back from a regional code to its language, then to the default', () => {
    expect(localizeSiteLabels(surface, 'de-AT').label).toBe('Einleitung');
    const polish = localizeSiteLabels(surface, 'pl');
    expect(polish.label).toBe('Introduction');
    expect(polish.fields[0]!.label).toBe('Nagłówek');
    expect(polish.description).toBe('The words above the page content.');
  });

  it('gives a translated description even without a default one', () => {
    const field = {
      ...surface.fields[0]!,
      description: undefined,
      descriptions: { de: 'Hilfetext' }
    };
    expect(localizeSiteLabels(field, 'de').description).toBe('Hilfetext');
    expect(localizeSiteLabels(field, 'en').description).toBeUndefined();
  });

  it('leaves the declared definition as it was', () => {
    localizeSiteLabels(surface, 'de');
    expect(surface.label).toBe('Introduction');
    expect(surface.fields[0]!.label).toBe('Heading');
  });

  it('refuses translations that are blank or not keyed by a language', () => {
    expect(() => validateEditableSurfaceDefinition(surface)).not.toThrow();
    expect(() =>
      validateEditableSurfaceDefinition({ ...surface, labels: { de: ' ' } })
    ).toThrow(/invalid translated labels/);
    expect(() =>
      validateEditableSurfaceDefinition({
        ...surface,
        fields: [{ ...surface.fields[0]!, labels: { German: 'Überschrift' } }]
      })
    ).toThrow(/invalid translated labels/);
  });
});

describe('the label an issue names', () => {
  it('names the collection, its item or the item field the issue concerns', () => {
    const wording = {
      label: 'Karten',
      itemLabel: 'Karte',
      itemFields: [{ path: 'title', label: 'Titel' }]
    };
    expect(issueFieldLabel('a.cards', 'a.cards', wording)).toBe('Karten');
    expect(issueFieldLabel('a.cards.order', 'a.cards', wording)).toBe('Karten');
    expect(issueFieldLabel('a.cards[2].title', 'a.cards', wording)).toBe(
      'Titel'
    );
    expect(issueFieldLabel('a.cards[2].id', 'a.cards', wording)).toBe('Karte');
    expect(issueFieldLabel('a.cards[2]', 'a.cards', wording)).toBe('Karte');
    expect(issueFieldLabel('a.cardsx', 'a.cards', wording)).toBeUndefined();
  });
});

describe('a data block summary', () => {
  const block = defineDataBlock({
    id: 'example.call-to-action',
    moduleId: 'example',
    kind: 'call-to-action',
    schemaVersion: 1,
    label: 'Call to action',
    description: 'A heading, a sentence and a link.',
    renderer: 'example.call-to-action',
    agentGuidance: 'One per section.',
    fields: [
      {
        path: 'heading',
        kind: 'text',
        label: 'Heading',
        localization: 'localized',
        capabilities: valueOnly,
        permissions: editorWritable
      },
      {
        path: 'text',
        kind: 'rich-text',
        label: 'Text',
        localization: 'localized',
        capabilities: valueOnly,
        permissions: editorWritable
      },
      {
        path: 'link',
        kind: 'link',
        label: 'Link',
        localization: 'localized',
        capabilities: valueOnly,
        permissions: editorWritable
      },
      {
        path: 'tone',
        kind: 'enum',
        label: 'Colour',
        options: [{ value: 'accent', label: 'Bright' }],
        localization: 'shared',
        capabilities: valueOnly,
        permissions: editorWritable
      }
    ]
  });

  it('shows text, choices by their label and links by their text', () => {
    expect(
      dataBlockSummary(block, {
        tone: 'accent',
        link: { href: '/en/features', label: 'See every feature' },
        text: '<p>Plan the <strong>week</strong>.</p>',
        heading: 'Start today'
      })
    ).toBe('Start today · Plan the week. · See every feature · Bright');
  });

  it('decodes character references in rich text', () => {
    expect(
      dataBlockSummary(block, {
        text: '<p>Fish &amp; chips&nbsp;&#8211; today</p>'
      })
    ).toBe('Fish & chips – today');
  });

  it('decodes every character reference and survives malformed ones', () => {
    expect(
      dataBlockSummary(block, {
        text: '<p>Caf&eacute; &copy; 2026</p><p>&#1114112; &#xD800;</p>'
      })
    ).toBe('Café © 2026 \uFFFD \uFFFD');
  });

  it('strips tags without a DOM parser, in linear time', () => {
    vi.stubGlobal('DOMParser', undefined);
    try {
      expect(
        dataBlockSummary(block, {
          text: '<p>Fish &amp; chips</p><p>&#1114112; &#xD800;</p>'
        })
      ).toBe('Fish & chips &#1114112; &#xD800;');
      const started = performance.now();
      dataBlockSummary(block, { text: `<p>Start ${'<'.repeat(40_000)}</p>` });
      expect(performance.now() - started).toBeLessThan(500);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shows the text values as they are without a definition', () => {
    expect(dataBlockSummary(undefined, { a: ' One ', b: 2, c: 'Two' })).toBe(
      'One · Two'
    );
  });
});

describe('the structured surface editor in German', () => {
  const mounted: Array<Record<string, unknown>> = [];
  afterEach(async () => {
    for (const view of mounted.splice(0)) await unmount(view);
    document.body.replaceChildren();
    delete page.data.interfaceLanguage;
  });

  it('shows the site wording in German and never the agent guidance', () => {
    page.data.interfaceLanguage = 'de';
    const target = document.createElement('div');
    document.body.append(target);
    mounted.push(
      flushSync(() =>
        mount(StructuredSurfaceEditor as never, {
          target,
          props: {
            surfaces: [surface],
            value: {
              formatVersion: 1,
              surfaces: {
                'example.intro': {
                  schemaVersion: 1,
                  values: {
                    heading: '',
                    tone: 'accent',
                    cards: [{ id: '', title: 'First' }]
                  }
                }
              }
            },
            issues: [
              {
                severity: 'error',
                code: 'required_field_missing',
                path: 'structuredContent.surfaces.example.intro.values.heading',
                message: 'Heading is required.',
                params: { label: 'Heading' }
              },
              {
                severity: 'error',
                code: 'invalid_collection_item_id',
                path: 'structuredContent.surfaces.example.intro.values.cards[0].id',
                message: 'This item needs a lasting identifier: Card.',
                params: { label: 'Card' }
              }
            ],
            onchange: vi.fn()
          } as never
        })
      ) as Record<string, unknown>
    );

    const text = target.textContent ?? '';
    expect(text).toContain('Einleitung');
    expect(text).toContain('Der Text über dem Seiteninhalt.');
    expect(text).toContain('Überschrift');
    expect(text).toContain('Eine kurze Zeile.');
    expect(text).toContain('Karten');
    expect(text).not.toContain('Preserve every stable card ID');
    expect(text).not.toContain('Heading is required');
    expect(text).toContain('Dieses Feld ist erforderlich: Überschrift.');
    // An issue on a collection item names the item, never the collection.
    expect(text).toContain(
      'Dieser Eintrag benötigt eine dauerhafte Kennung: Karte.'
    );
  });
});

describe('the reference site wording', () => {
  it('declares German and Polish for every label an editor sees', () => {
    const missing: string[] = [];
    const walk = (value: unknown, path: string) => {
      if (!value || typeof value !== 'object') return;
      const record = value as Record<string, unknown>;
      if (typeof record.label === 'string') {
        const labels = record.labels as Record<string, unknown> | undefined;
        for (const language of ['de', 'pl']) {
          if (!labels?.[language]) missing.push(`${path} ${language}`);
        }
      }
      for (const [key, child] of Object.entries(record)) {
        if (key !== 'labels') walk(child, `${path}.${key}`);
      }
    };
    walk(northstarSiteModule.editableSurfaces, 'editableSurfaces');
    walk(northstarSiteModule.blocks, 'blocks');
    walk(northstarCollections, 'collections');
    walk(northstarCallToActionBlock, 'callToAction');
    for (const profile of northstarSiteModule.pageEditorProfiles) {
      if (!('creation' in profile) || !profile.creation) continue;
      walk(
        {
          label: profile.creation.label,
          labels: profile.creation.labels
        },
        `pageEditorProfiles.${profile.id}.creation`
      );
    }
    expect(missing).toEqual([]);
  });
});
