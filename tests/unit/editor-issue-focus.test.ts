// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { focusEditorField } from '@carlinacms/sveltekit/editor/editor-issues';

const render = (html: string) => {
  document.body.innerHTML = html;
  return document.body;
};

describe('moving focus to the field an issue names', () => {
  afterEach(() => document.body.replaceChildren());

  it('focuses the typing surface of a rich-text field, not its toolbar', () => {
    const root = render(`
      <div data-editor-field="bodyHtml">
        <button type="button">Add block</button>
        <div contenteditable="true" id="surface"></div>
      </div>`);
    expect(focusEditorField(root, 'bodyHtml')).toBe(true);
    expect(document.activeElement?.id).toBe('surface');
  });

  it('prefers the control marked invalid inside the most specific field', () => {
    const root = render(`
      <section data-editor-field="structuredContent.surfaces.a">
        <input id="surface-level">
        <div data-editor-field="structuredContent.surfaces.a.values.cta">
          <input id="href">
          <input id="label" aria-invalid="true">
        </div>
      </section>`);
    expect(
      focusEditorField(root, 'structuredContent.surfaces.a.values.cta.label')
    ).toBe(true);
    expect(document.activeElement?.id).toBe('label');
  });

  it('makes a field without an enabled control focusable instead', () => {
    const root = render(`
      <div data-editor-field="heroAlt"><textarea disabled></textarea></div>`);
    expect(focusEditorField(root, 'heroAlt')).toBe(true);
    const field = root.querySelector<HTMLElement>('[data-editor-field]')!;
    expect(document.activeElement).toBe(field);
    expect(field.tabIndex).toBe(-1);
  });

  it('reports a field that is not on screen', () => {
    const root = render('<div data-editor-field="h1"><input></div>');
    expect(focusEditorField(root, 'socialImageAlt')).toBe(false);
    expect(focusEditorField(root, 'h10')).toBe(false);
  });
});
