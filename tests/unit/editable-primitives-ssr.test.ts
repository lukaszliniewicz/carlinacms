import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import EditableHarness from '../support/editable/EditableHarness.svelte';
import LayoutPage from '../support/editable/LayoutPage.svelte';

const page = {
  h1: 'Make progress legible.',
  introduction: 'One calm place for notes.',
  bodyHtml: '<p>Body copy.</p>'
};
const values = {
  label: 'Calm collaboration',
  note: 'A short note.',
  link: { href: '/en/features', label: 'Explore' },
  image: { src: '/media/abc', alt: 'A desk' },
  cards: [
    { id: 'one', title: 'First' },
    { id: 'two', title: 'Second' }
  ]
};

/** The rendered markup without Svelte's hydration comments. */
const markup = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '');

describe('edit primitives on public pages', () => {
  it("render the site's own markup and nothing else", () => {
    const html = markup(
      render(EditableHarness, { props: { page, values } }).body
    );

    expect(html).toContain('<h1>Make progress legible.</h1>');
    expect(html).toContain('<p class="intro">One calm place for notes.</p>');
    expect(html).toContain('<p class="label">Calm collaboration</p>');
    expect(html).toContain('<a class="cta" href="/en/features">Explore</a>');
    expect(html).toContain(
      '<figure class="frame"><img src="/media/abc" alt="A desk"/>'
    );
    expect(html).toContain('<p class="note">A short note.</p>');
    expect(html).toMatch(
      /<ul class="cards"><li class="card">\s*First\s*<\/li><li class="card">\s*Second\s*<\/li><\/ul>/
    );
    expect(html).toContain('<p>Body copy.</p>');
    expect(html).not.toMatch(/contenteditable|cms-edit|data-editor-field/);
  });

  it('leave out links without an address, absent images and hidden content', () => {
    const html = markup(
      render(EditableHarness, {
        props: {
          page,
          values: { cards: [], link: { href: '' } },
          noteVisible: false
        }
      }).body
    );

    expect(html).not.toContain('<a');
    expect(html).not.toContain('<figure');
    expect(html).not.toContain('class="note"');
    expect(html).toContain('<p class="label"></p>');
    expect(html).toContain('<ul class="cards"></ul>');
  });

  it('read draft-free values and place nothing in a site layout', () => {
    const html = markup(
      render(LayoutPage, {
        props: {
          page: {
            h1: 'A house above the valley.',
            introduction: 'For twelve.'
          },
          values: {
            layout: 'wide',
            story: '<p>Built in 1936.</p>',
            facts: [{ id: 'guests', value: '12' }],
            slides: [
              { id: 'garden', caption: 'Garden' },
              { id: 'porch', caption: 'Porch' }
            ]
          },
          withStory: true
        }
      }).body
    );

    expect(html).toContain('data-layout="wide"');
    expect(html).toContain('<h1>A house above the valley.</h1>');
    expect(html).toContain('<p class="echo">A house above the valley.</p>');
    expect(html).toContain('<p>Built in 1936.</p>');
    expect(html).toMatch(
      /<ol class="thumbs">\s*<li>Garden<\/li><li>Porch<\/li>/
    );
    expect(html).toMatch(/<p class="slider-add"><\/p>/);
    expect(html).not.toMatch(/contenteditable|cms-edit|data-editor-field/);
  });
});
