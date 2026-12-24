import { readdirSync, readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';
import {
  colorContrastRatio,
  createBaseThemeDefinition,
  resolveTheme
} from '@carlinacms/core/theme';
import {
  adminColors,
  adminSidebarBootstrapScript,
  adminSidebarStorageKey,
  resolveAdminThemePresentation
} from '@carlinacms/sveltekit/admin/theme';
import {
  applyThemePreference,
  normalizeThemePreference,
  resolveThemeMode,
  setThemePreference,
  themePreferenceBootstrapScript,
  themePreferenceStorageKey
} from '@carlinacms/sveltekit/theme-preference';
import { stylesheet } from '../helpers/stylesheet';

const source = (relative: string) =>
  readFileSync(new URL(`../../${relative}`, import.meta.url), 'utf8');

describe('shared administration presentation', () => {
  it('keeps its own colours whatever the site looks like', () => {
    const adminCss = (primary: string) =>
      resolveAdminThemePresentation(
        resolveTheme(
          createBaseThemeDefinition({
            siteId: 'example',
            include: ['color.background', 'color.text', 'color.primary'],
            defaults: { 'color.primary': { light: primary, dark: primary } }
          })
        ),
        'example'
      );
    const violet = adminCss('#65439b');
    const yellow = adminCss('#ffff00');
    const adminRules = (css: string) => css.match(/--cms-admin-[^;]+;/gu);

    expect(violet.storageKey).toBe('example-theme-preference');
    // The site's own variables stay, for previews of its pages.
    expect(violet.cssText).toContain('--cms-color-primary:#65439b');
    expect(adminRules(violet.cssText)).toEqual(adminRules(yellow.cssText));
    expect(violet.cssText).toContain(
      `:root[data-theme="dark"]{color-scheme:dark;--cms-admin-canvas:${adminColors.dark.canvas};`
    );
  });

  it.each(['light', 'dark'] as const)(
    'reads clearly in the %s mode',
    (mode) => {
      const colors = adminColors[mode];
      const surfaces = [colors.canvas, colors.panel, colors.subtle];
      for (const text of [
        colors.ink,
        colors.muted,
        colors.link,
        colors.success,
        colors.warning,
        colors.danger
      ]) {
        for (const surface of surfaces) {
          expect(colorContrastRatio(text, surface)).toBeGreaterThanOrEqual(4.5);
        }
      }
      for (const [text, surface] of [
        [colors.ink, colors.selected],
        [colors['primary-contrast'], colors.primary],
        [colors['accent-contrast'], colors.accent]
      ]) {
        expect(colorContrastRatio(text, surface)).toBeGreaterThanOrEqual(4.5);
      }
    }
  );

  it('falls back to the light colours on a page without ThemeHead', () => {
    const tokens = source(
      'packages/cms-sveltekit/src/components/admin/profile-tokens.css'
    );
    for (const [name, value] of Object.entries(adminColors.light)) {
      expect(tokens).toContain(`--cms-admin-${name}: ${value};`);
    }
  });

  it('labels things in plain words', () => {
    const files = ['packages/cms-sveltekit/src/components', 'packages/modules']
      .flatMap((root) =>
        readdirSync(new URL(`../../${root}`, import.meta.url), {
          recursive: true,
          encoding: 'utf8'
        }).map((file) => `${root}/${file}`)
      )
      .filter(
        (file) =>
          /\.(?:css|svelte)$/u.test(file) && !file.includes('node_modules')
      );
    expect(files.length).toBeGreaterThan(100);
    const decorated = files.filter((file) =>
      /text-transform: uppercase|border-radius: 999px|class="eyebrow">\{t\(/u.test(
        source(file)
      )
    );
    expect(decorated).toEqual([]);
  });

  it('keeps a fixed-colour implementation fixed and removes its switch', () => {
    const resolved = resolveTheme(
      createBaseThemeDefinition({
        siteId: 'light-only',
        colorModes: ['light'],
        include: [
          'color.background',
          'color.surface',
          'color.text',
          'color.primary',
          'color.primary-contrast'
        ]
      })
    );
    const presentation = resolveAdminThemePresentation(resolved, 'light-only');

    expect(resolved.colorModes).toEqual(['light']);
    expect(presentation).toMatchObject({
      colorModes: ['light'],
      fixedMode: 'light',
      storageKey: undefined
    });
    expect(presentation.cssText).toContain('color-scheme:light');
    expect(presentation.cssText).toContain(
      ':root[data-theme="light"],:root[data-theme="dark"]{color-scheme:light;'
    );
    expect(presentation.cssText).not.toContain(
      '@media (prefers-color-scheme:dark)'
    );
  });

  it('shares a deterministic system/light/dark preference contract', () => {
    expect(themePreferenceStorageKey('example')).toBe(
      'example-theme-preference'
    );
    expect(normalizeThemePreference('unknown')).toBe('system');
    expect(resolveThemeMode('system', true)).toBe('dark');

    const values = new Map<string, string>();
    const root = { dataset: {} } as unknown as HTMLElement;
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
      removeItem: (key: string) => {
        values.delete(key);
      }
    };
    const environment = {
      root,
      storage,
      media: { matches: true }
    };
    expect(
      applyThemePreference('example-theme-preference', environment)
    ).toEqual({ preference: 'system', mode: 'dark' });
    setThemePreference('example-theme-preference', 'light', environment);
    expect(root.dataset).toMatchObject({
      theme: 'light',
      themePreference: 'light'
    });
    expect(values.get('example-theme-preference')).toBe('light');
    expect(
      themePreferenceBootstrapScript('example-theme-preference')
    ).toContain('document.documentElement');
  });

  it('restores desktop collapse before paint and keeps it site-scoped', () => {
    const storageKey = adminSidebarStorageKey('example');
    expect(storageKey).toBe('example-admin-sidebar-collapsed');
    const bootstrap = adminSidebarBootstrapScript(storageKey);
    expect(bootstrap).toContain(storageKey);
    expect(bootstrap).toContain('cmsAdminSidebar');
    const root = { dataset: {} } as HTMLElement;
    Function(
      'document',
      'localStorage',
      bootstrap
    )(
      { documentElement: root },
      {
        getItem: (key: string) => (key === storageKey ? 'true' : null)
      }
    );
    expect(root.dataset.cmsAdminSidebar).toBe('collapsed');

    const shell = source(
      'packages/cms-sveltekit/src/components/admin/AdminShell.svelte'
    );
    expect(() => compile(shell, { generate: 'server' })).not.toThrow();
    expect(shell).toContain('aria-expanded={!collapsed}');
    expect(shell).toContain("'sidebar-collapsed': collapsed");
    expect(shell).toContain('localStorage.setItem');
  });

  it('uses the semantic palette and explicit overflow fallbacks', () => {
    const adminCss = stylesheet(
      'packages/cms-sveltekit/src/components/admin/admin-profile.css'
    );
    const editorCss = stylesheet(
      'packages/cms-sveltekit/src/components/admin/editor-profile.css'
    );

    expect(adminCss).not.toContain('color-scheme: light dark');
    expect(adminCss).toContain('scrollbar-gutter: stable');
    expect(adminCss).toContain('.admin-sidebar:focus-within');
    expect(adminCss).toContain('@media (forced-colors: active)');
    expect(adminCss).toContain('@media (hover: none), (pointer: coarse)');
    expect(adminCss).toContain('color: var(--cms-admin-link)');
    expect(adminCss).toContain('color: var(--cms-admin-accent-contrast)');
    expect(adminCss).toContain('.admin-frame *::before');
    expect(editorCss).toContain('var(--cms-admin-panel)');
    expect(editorCss).toContain('var(--cms-admin-link)');
    expect(editorCss).toContain('.inline-publish');
    expect(adminCss).toContain("a[aria-current='page']");
    expect(editorCss).toContain('var(--cms-admin-accent-contrast)');
    expect(
      source('packages/cms-sveltekit/src/components/admin/admin-profile.css')
    ).toContain("@import './profile-tokens.css';");
    expect(
      source('packages/cms-sveltekit/src/components/admin/editor-profile.css')
    ).toContain("@import './profile-tokens.css';");
  });

  it('isolates authentication heading scale in a reusable shell', () => {
    const auth = source(
      'packages/cms-sveltekit/src/components/admin/AdminAuthShell.svelte'
    );
    const css = stylesheet(
      'packages/cms-sveltekit/src/components/admin/admin-profile.css'
    );
    expect(() => compile(auth, { generate: 'server' })).not.toThrow();
    expect(auth).toContain('auth-card-heading');
    expect(css).toContain('.auth-card-heading h1');
    expect(css).toContain('var(--cms-admin-primary)');
  });

  it('ships reusable frontend-entry and OAuth consent presentation', () => {
    const launcher = source(
      'packages/cms-sveltekit/src/components/FrontendEditorLauncher.svelte'
    );
    const consent = source(
      'packages/cms-sveltekit/src/components/admin/AdminOAuthConsent.svelte'
    );
    const regularPage = source(
      'packages/cms-sveltekit/src/components/RegularPage.svelte'
    );

    expect(() => compile(launcher, { generate: 'server' })).not.toThrow();
    expect(() => compile(consent, { generate: 'server' })).not.toThrow();
    expect(launcher).toContain('frontendEditorLauncherText');
    expect(launcher).toContain('data-sveltekit-reload');
    expect(consent).toContain('oauth-consent-card');
    expect(regularPage).toContain('header?: Snippet');
    expect(regularPage).toContain('{@render header()}');
  });

  it('makes the shared brand picker MIME-role aware', () => {
    const brand = source(
      'packages/cms-sveltekit/src/components/admin/AdminBrand.svelte'
    );
    const picker = source(
      'packages/cms-sveltekit/src/components/admin/MediaPicker.svelte'
    );
    const mediaPickerTextSource = source(
      'packages/cms-sveltekit/src/components/admin/media-picker.text.ts'
    );

    expect(() => compile(brand, { generate: 'server' })).not.toThrow();
    expect(() => compile(picker, { generate: 'server' })).not.toThrow();
    expect(brand).toContain('acceptedMimeTypes={role.acceptedMimeTypes}');
    expect(picker).toContain('asset.mimeType');
    expect(picker).toContain('accept={fileAccept}');
    expect(mediaPickerTextSource).toContain(
      'SVG files are cleaned of scripts and need a set width and height'
    );
  });

  it('keeps Mermaid editing, lazy rendering, and diagram zoom reusable', () => {
    const editor = source(
      'packages/cms-sveltekit/src/components/admin/RichTextEditor.svelte'
    );
    const preview = source(
      'packages/cms-sveltekit/src/components/admin/MermaidPreview.svelte'
    );
    const renderer = source(
      'packages/cms-sveltekit/src/components/ContentRenderer.svelte'
    );
    const lightbox = source(
      'packages/cms-sveltekit/src/components/MediaLightbox.svelte'
    );
    const diagrams = source('packages/cms-sveltekit/src/diagrams/mermaid.ts');

    for (const component of [editor, preview, renderer, lightbox]) {
      expect(() => compile(component, { generate: 'server' })).not.toThrow();
    }
    expect(editor).toContain("startBlock('mermaid')");
    expect(editor).toContain('<MermaidPreview');
    expect(preview).toContain('renderMermaidSvg');
    expect(renderer).toContain('IntersectionObserver');
    expect(renderer).not.toContain("from 'mermaid'");
    expect(diagrams).toContain("import('mermaid')");
    expect(lightbox).toContain("'diagram'");
    expect(lightbox).toContain('style:width={`${zoom * 100}%`}');
  });

  it('namespaces framework-owned media and translation editor surfaces', () => {
    const modal = source(
      'packages/cms-sveltekit/src/components/admin/MediaEditorModal.svelte'
    );
    const editor = source(
      'packages/cms-sveltekit/src/components/admin/RichTextEditor.svelte'
    );
    const workspace = source(
      'packages/cms-sveltekit/src/components/admin/TranslationWorkspace.svelte'
    );
    const pageEditor = source(
      'packages/cms-sveltekit/src/components/admin/PageEditor.svelte'
    );
    const media = source(
      'packages/cms-sveltekit/src/components/admin/AdminMedia.svelte'
    );
    const targetSelector = source(
      'packages/cms-sveltekit/src/components/TargetLocaleSelector.svelte'
    );
    const adminCss = stylesheet(
      'packages/cms-sveltekit/src/components/admin/admin-profile.css'
    );
    const regularPage = source(
      'packages/cms-sveltekit/src/components/RegularPage.svelte'
    );
    const css = stylesheet(
      'packages/cms-sveltekit/src/components/admin/editor-profile.css'
    );

    expect(modal).toContain('class="cms-media-focus-editor"');
    expect(modal).not.toContain('class="media-focus-editor"');
    expect(css).toContain('.cms-media-focus-editor');
    expect(editor).toContain('contextualFormatting');
    expect(editor).toContain("'translation-context-toolbar': translation");
    expect(editor).toContain('class="inline-text-more"');
    expect(workspace).toContain('initialEditBoth = true');
    expect(workspace).toContain('class="translation-readonly-content"');
    expect(pageEditor).toContain('let editBothPages = $state(true)');
    // Saves, publication review decisions and issue lists go through the
    // shared draft session; page-editor-recovery.test.ts exercises them.
    expect(pageEditor).toContain('createDraftSession');
    expect(pageEditor).toContain('issues={session.publishIssues.blockers}');
    expect(regularPage).toContain('let editBothPages = $state(true)');
    expect(targetSelector).not.toContain('targets.length === 1');
    expect(targetSelector).toContain('targets.length > 1');
    expect(media).not.toContain('data.targetLocales.length === 1');
    expect(adminCss).toContain('.media-library-search');
    expect(editor).toContain('document.documentElement.clientWidth');
    expect(css).toContain('.translation-unit-columns');
    expect(css).toContain(
      '.translation-source-value:has(> .translation-editor-surface)'
    );
    // Absolute in the editor surface, so a transformed ancestor cannot
    // misplace it the way a fixed toolbar was.
    expect(css).toMatch(/\.inline-text-toolbar \{[\s\S]*?position: absolute;/);
    expect(editor).toContain(
      'surfaceRect = editorSurface.getBoundingClientRect()'
    );
  });
});
