import { describe, expect, it } from 'vitest';
import {
  classNames,
  decodeHtmlEntities,
  escapeHtmlAttribute,
  readTagAttributes,
  setTagAttribute,
  topLevelElements
} from '@carlinacms/core/block-markup';

describe('block markup tokenizer', () => {
  it('reads only top-level elements and keeps their markup spans', () => {
    const html =
      '<section data-block-id="outer"><p>Nested <strong>text</strong></p></section><p>Second</p>';
    const elements = topLevelElements(html);

    expect(elements.map((element) => element.tagName)).toEqual([
      'section',
      'p'
    ]);
    expect(elements[0]!.html).toBe(
      '<section data-block-id="outer"><p>Nested <strong>text</strong></p></section>'
    );
    expect(elements[1]!.html).toBe('<p>Second</p>');
    expect(elements[0]!.end).toBe(elements[1]!.start);
  });

  it('handles void and self-closing elements without swallowing siblings', () => {
    const html =
      '<p>One<br>two</p><img src="/media/a" alt="A"><hr><p>After</p>';
    const elements = topLevelElements(html);

    expect(elements.map((element) => element.tagName)).toEqual([
      'p',
      'img',
      'hr',
      'p'
    ]);
    expect(elements[1]!.html).toBe('<img src="/media/a" alt="A">');
    expect(elements[3]!.html).toBe('<p>After</p>');
  });

  it('runs an unclosed element to the end of the fragment', () => {
    const html = '<p>Closed</p><section data-block-id="open"><p>Still open';
    const elements = topLevelElements(html);

    expect(elements).toHaveLength(2);
    expect(elements[1]).toMatchObject({
      tagName: 'section',
      attributes: { 'data-block-id': 'open' },
      end: html.length
    });
    expect(elements[1]!.html).toBe(
      '<section data-block-id="open"><p>Still open'
    );
  });

  it('skips comments and doctype declarations', () => {
    const html =
      '<!-- <p>hidden</p> --><!DOCTYPE html><p>Visible</p><!-- end -->';
    expect(topLevelElements(html).map((element) => element.html)).toEqual([
      '<p>Visible</p>'
    ]);
  });

  it('decodes entities in attribute values and text helpers', () => {
    expect(
      decodeHtmlEntities(
        'Tom &amp; Jerry &quot;go&quot; &lt;x&gt; &#233; &#x1F600; &unknown;'
      )
    ).toBe('Tom & Jerry "go" <x> é 😀 &unknown;');
    expect(decodeHtmlEntities('&#0; &#x110000;')).toBe('&#0; &#x110000;');
  });

  it('reads quoted, unquoted and boolean attributes with first value winning', () => {
    const attributes = readTagAttributes(
      `<section CLASS="data-content-block content-block-note" data-quote='It&#39;s "fine" &amp; calm' data-count=3 hidden data-count="4" />`
    );

    expect(attributes).toEqual({
      class: 'data-content-block content-block-note',
      'data-quote': `It's "fine" & calm`,
      'data-count': '3',
      hidden: ''
    });
    expect(classNames(attributes)).toEqual([
      'data-content-block',
      'content-block-note'
    ]);
  });

  it('escapes attribute values symmetrically', () => {
    const value = `A "quote" & <tag> / café`;
    const escaped = escapeHtmlAttribute(value);
    expect(escaped).toBe('A &quot;quote&quot; &amp; &lt;tag&gt; / café');
    expect(
      readTagAttributes(`<p data-value="${escaped}"></p>`)['data-value']
    ).toBe(value);
  });

  it('sets an attribute without touching text inside other attribute values', () => {
    const tag = `<section data-block-data="{&quot;text&quot;:&quot; data-block-id='spoof'&quot;}" data-block-id="real">`;
    expect(readTagAttributes(tag)['data-block-id']).toBe('real');

    const replaced = setTagAttribute(tag, 'data-block-id', 'next');
    expect(replaced).toBe(
      `<section data-block-data="{&quot;text&quot;:&quot; data-block-id='spoof'&quot;}" data-block-id="next">`
    );
    expect(
      setTagAttribute(
        '<p data-block-id="a" class="x">',
        'data-block-id',
        undefined
      )
    ).toBe('<p class="x">');
    expect(setTagAttribute('<img src="/a" />', 'alt', 'A & "B"')).toBe(
      '<img src="/a" alt="A &amp; &quot;B&quot;"/>'
    );
  });
});
