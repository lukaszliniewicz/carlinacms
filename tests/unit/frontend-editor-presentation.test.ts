import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';
import { stylesheet } from '../helpers/stylesheet';

const source = (relative: string) =>
  readFileSync(new URL(`../../${relative}`, import.meta.url), 'utf8');

describe('frontend editor presentation contract', () => {
  it('uses a focus-safe native dialog for media selection', () => {
    const dialog = source(
      'packages/cms-sveltekit/src/components/admin/EditorDialog.svelte'
    );
    const pickerDialog = source(
      'packages/cms-sveltekit/src/components/admin/MediaPickerDialog.svelte'
    );
    const field = source(
      'packages/cms-sveltekit/src/components/admin/StructuredFieldControl.svelte'
    );
    // The media control lives in the value control, which every structured
    // field and the data block form share.
    const valueControl = source(
      'packages/cms-sveltekit/src/components/admin/StructuredValueControl.svelte'
    );

    expect(() => compile(dialog, { generate: 'server' })).not.toThrow();
    expect(() => compile(pickerDialog, { generate: 'server' })).not.toThrow();
    expect(() => compile(field, { generate: 'server' })).not.toThrow();
    expect(() => compile(valueControl, { generate: 'server' })).not.toThrow();
    expect(dialog).toContain('<dialog');
    expect(dialog).toContain('node.showModal()');
    expect(dialog).toContain('restoreFocus');
    expect(dialog).toContain('oncancel=');
    expect(pickerDialog).toContain('<MediaPicker');
    expect(field).toContain('<StructuredValueControl');
    expect(valueControl).toContain('<MediaPickerDialog');
    expect(valueControl).toContain('aria-haspopup="dialog"');
    expect(valueControl).not.toContain('structured-media-picker');
  });

  it('styles the current rich-text and media-picker DOM contract', () => {
    const css = stylesheet(
      'packages/cms-sveltekit/src/components/admin/editor-profile.css'
    );

    expect(css).toContain('.block-editor-toolbar');
    expect(css).toContain('.block-format-actions');
    expect(css).toContain('.full-editor-surface');
    expect(css).toContain('.block-drag-handle');
    expect(css).toContain('.element-palette');
    expect(css).toContain('.editor-dialog::backdrop');
    expect(css).toContain('.media-picker-sources');
    expect(css).toContain('.media-picker-choice');
    expect(css).toContain('.media-crop-trigger');
    expect(css).toContain('overflow-wrap: anywhere');
    expect(css).toContain('@media (max-width: 420px)');
  });

  it('gives no weight to the layout of the page that is edited', () => {
    const profile =
      'packages/cms-sveltekit/src/components/admin/editor-profile/';
    const page =
      /\.(?:page-hero|page-content|regular-main|inline-body-region)/u;
    // FrontendEditorAssets protects these rules from the site's own.
    expect(stylesheet(`${profile}controls.css`)).not.toMatch(page);
    const selectors = [
      ...stylesheet(`${profile}content.css`).matchAll(/([^{};]+)\{/gu)
    ].map(([, selector]) => selector.replace(/\/\*[^]*?\*\//gu, '').trim());
    // Weightless only when one `:where()` holds the whole selector.
    const weightless = (selector: string) => {
      if (!selector.startsWith(':where(')) return false;
      let depth = 0;
      const end = [...selector].findIndex((character) => {
        if (character === '(') depth += 1;
        return character === ')' && (depth -= 1) === 0;
      });
      return end === selector.length - 1;
    };
    expect(weightless(':where(.page-hero :is(figure, img))')).toBe(true);
    expect(weightless(':where(.a) > .page-hero:not(.b)')).toBe(false);
    const layout = selectors.filter((text) => page.test(text));
    expect(layout).not.toEqual([]);
    expect(layout.filter((text) => !weightless(text))).toEqual([]);
  });

  it('documents the implementation UX and verification boundary', () => {
    const guidance = source('docs/frontend-editing-experience.md');
    const implementationGuide = source('docs/implementation-authoring.md');

    expect(guidance).toContain('Modal task');
    expect(guidance).toContain('MediaPickerDialog');
    expect(guidance).toContain('Focus returns');
    expect(guidance).toContain('320 CSS pixels');
    expect(guidance).toContain('No edit-mode route creates horizontal');
    expect(implementationGuide).toContain('frontend-editing-experience.md');
  });
});
