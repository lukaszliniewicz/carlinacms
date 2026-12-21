import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';
import {
  defaultBrandProfileDefinition,
  fallbackBrandProfile,
  normalizeBrandProfilePayload,
  validateBrandMediaAsset,
  validateBrandProfileDefinition,
  validateBrandProfilePayload
} from '@carlinacms/core/brand';
import {
  fallbackSiteSeo,
  normalizeSiteSeoPayload,
  validateSiteSeoPayload
} from '@carlinacms/core/site-seo';
import {
  colorContrastRatio,
  createBaseThemeDefinition,
  defaultThemePayload,
  resolveTheme,
  validateThemePayload
} from '@carlinacms/core/theme';
import {
  resolveSeoPresentation,
  resolveSeo,
  serializeJsonLd,
  structuredData
} from '@carlinacms/sveltekit/seo';
import {
  readPublicSitePresentation,
  readSitePresentation
} from '@carlinacms/sveltekit/server/presentation-service';
import { northstarSiteDefinition } from '$lib/site/definition';
import { pages } from '$lib/site/content';

describe('presentation contracts', () => {
  it('renders resolved theme CSS as dynamic document-head content', () => {
    const source = readFileSync(
      new URL(
        '../../packages/cms-sveltekit/src/components/ThemeHead.svelte',
        import.meta.url
      ),
      'utf8'
    );
    const compiled = compile(source, { generate: 'server' }).js.code;

    expect(compiled).toContain(
      '$.html(`<style id="carlinacms-theme">${cssText}</style>`)'
    );
    expect(compiled).not.toContain(
      '<style id="carlinacms-theme">{cssText}</style>'
    );
  });

  it('provides guarded editor aliases with public presentation data', async () => {
    const presentation = await readSitePresentation('en');

    expect(presentation.theme).toMatchObject({
      resolved: { cssText: expect.stringContaining('--cms-color-primary') }
    });
    expect(presentation.editorTheme?.cssText).toContain('--cms-admin-link');
    expect(presentation.editorTheme?.storageKey).toBe(
      'northstar-theme-preference'
    );
  });

  it('projects only renderable presentation data for anonymous routes', async () => {
    const presentation = await readPublicSitePresentation('en');
    const serialized = JSON.stringify(presentation);

    expect(presentation.theme).toEqual({
      resolved: {
        cssText: expect.stringContaining('--cms-color-primary')
      },
      preference: {
        storageKey: 'northstar-theme-preference'
      }
    });
    expect(presentation.brand?.resolved).toBeDefined();
    expect(presentation.seo?.payload).toBeDefined();
    expect(serialized).not.toContain('"definition"');
    expect(serialized).not.toContain('"editorTheme"');
    expect(serialized).not.toContain('"issues"');
    expect(serialized).not.toContain('"lockVersion"');
    expect(serialized).not.toContain('"mediaId"');
    expect(serialized).not.toContain('"persistenceAvailable"');
    expect(serialized).not.toContain('"stored"');
  });

  it('emits JSON-LD as valid, script-safe SSR content', () => {
    const value = {
      '@context': 'https://schema.org',
      name: '</script><script>alert("x")</script>',
      separators: '\u2028\u2029'
    };
    const serialized = serializeJsonLd(value);
    expect(serialized).not.toContain('</script>');
    expect(serialized).toContain('\\u003c/script\\u003e');
    expect(JSON.parse(serialized)).toEqual(value);

    const source = readFileSync(
      new URL(
        '../../packages/cms-sveltekit/src/components/SeoHead.svelte',
        import.meta.url
      ),
      'utf8'
    );
    const compiled = compile(source, {
      generate: 'server'
    }).js.code;
    expect(compiled).toContain('application/ld+json');
    expect(compiled).toContain('jsonLdText');
    expect(source).toContain('alternate.locale !== page.locale');
    expect(source).not.toContain('{JSON.stringify(jsonLd)}');
  });

  it('uses immutable site identity as the initial brand fallback', () => {
    expect(fallbackBrandProfile(northstarSiteDefinition)).toEqual({
      schemaVersion: 1,
      organization: {
        name: 'Northstar Labs',
        countryCode: 'PL',
        contactType: 'product support'
      },
      media: {}
    });
  });

  it('accepts sanitized SVG logos while keeping social cards raster-only', () => {
    const logoRole = defaultBrandProfileDefinition.roles.find(
      (role) => role.id === 'public-logo'
    )!;
    const socialRole = defaultBrandProfileDefinition.roles.find(
      (role) => role.id === 'default-social-image'
    )!;

    expect(logoRole.acceptedMimeTypes).toContain('image/svg+xml');
    expect(socialRole.acceptedMimeTypes).not.toContain('image/svg+xml');
    expect(
      validateBrandMediaAsset(logoRole, {
        mimeType: 'image/svg+xml',
        width: 24,
        height: 12
      })
    ).toEqual([]);
    expect(
      validateBrandMediaAsset(socialRole, {
        mimeType: 'image/svg+xml',
        width: 1200,
        height: 630
      })
    ).toContainEqual(
      expect.objectContaining({
        code: 'unsupported_media_type'
      })
    );
    expect(
      validateBrandMediaAsset(socialRole, {
        mimeType: 'image/jpeg',
        width: 300,
        height: 158
      })
    ).toContainEqual(
      expect.objectContaining({
        code: 'media_too_small'
      })
    );

    expect(() =>
      validateBrandProfileDefinition({
        ...defaultBrandProfileDefinition,
        roles: defaultBrandProfileDefinition.roles.map((role) =>
          role.id === 'default-social-image'
            ? {
                ...role,
                acceptedMimeTypes: [...role.acceptedMimeTypes, 'image/svg+xml']
              }
            : role
        )
      })
    ).toThrow('social image must remain raster');
  });

  it('requires localized alternative text for meaningful brand media', () => {
    const fallback = fallbackBrandProfile(northstarSiteDefinition);
    const result = validateBrandProfilePayload(
      {
        schemaVersion: 1,
        roles: [
          {
            id: 'organization-logo',
            label: 'Organisation logo',
            description: 'Formal identity.',
            optional: true,
            acceptedMimeTypes: ['image/png'],
            preserveAlpha: true,
            localizedAlt: true,
            decorativeAllowed: false
          }
        ],
        editableOrganizationFields: ['name']
      },
      northstarSiteDefinition,
      {
        ...fallback,
        media: {
          'organization-logo': {
            mediaId: 'asset-one',
            decorative: false,
            alt: { en: 'Northstar Labs', de: '' }
          }
        }
      }
    );

    expect(result.valid).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        path: 'media.organization-logo.alt.de',
        code: 'invalid_alternative_text'
      })
    );
  });

  it('resolves only declared theme values to stable CSS variables', () => {
    const definition = createBaseThemeDefinition({
      siteId: 'northstar',
      include: [
        'color.background',
        'color.text',
        'typography.body-font',
        'shape.radius-medium'
      ]
    });
    const payload = defaultThemePayload(definition);
    const resolved = resolveTheme(definition, payload);

    expect(resolved.variables.light).toMatchObject({
      '--cms-color-background': '#ffffff',
      '--cms-color-text': '#211f25',
      '--cms-typography-body-font':
        'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
      '--cms-shape-radius-medium': '0.75rem'
    });
    expect(resolved.cssText).toContain('@media (prefers-color-scheme:dark)');
    expect(resolved.cssText).toContain(
      ':root[data-theme="light"]{color-scheme:light;'
    );
    expect(resolved.cssText).toContain(
      ':root[data-theme="dark"]{color-scheme:dark;'
    );
    expect(resolved.cssText).not.toContain('url(');
  });

  it('supports an explicit fixed site colour mode', () => {
    const definition = createBaseThemeDefinition({
      siteId: 'fixed-light',
      colorModes: ['light'],
      include: ['color.background', 'color.text']
    });
    const resolved = resolveTheme(definition);

    expect(definition.colorModes).toEqual(['light']);
    expect(resolved.colorModes).toEqual(['light']);
    expect(resolved.cssText).toContain('color-scheme:light');
    expect(resolved.cssText).toContain(
      ':root[data-theme="light"],:root[data-theme="dark"]{color-scheme:light;'
    );
    expect(resolved.cssText).not.toContain(
      '@media (prefers-color-scheme:dark)'
    );
    expect(() =>
      createBaseThemeDefinition({
        siteId: 'invalid-modes',
        colorModes: ['dark', 'light'],
        include: ['color.background']
      })
    ).toThrow('Theme colorModes');
  });

  it('rejects undeclared theme values and reports contrast warnings', () => {
    const definition = createBaseThemeDefinition({
      siteId: 'northstar',
      include: ['color.background', 'color.text']
    });
    const result = validateThemePayload(definition, {
      schemaVersion: 1,
      values: {
        'color.background': {
          light: '#ffffff',
          dark: '#16151a'
        },
        'color.text': {
          light: '#ffffff',
          dark: '#16151a'
        },
        'color.unknown': { light: '#ffffff', dark: '#000000' }
      }
    });

    expect(result.valid).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({ code: 'unknown_token' })
    );
    expect(colorContrastRatio('#ffffff', '#ffffff')).toBe(1);
    expect(() =>
      resolveTheme(definition, {
        schemaVersion: 1,
        values: {
          'color.background': {
            light: 'url(https://example.com)',
            dark: '#16151a'
          },
          'color.text': {
            light: '#211f25',
            dark: '#f4f1f7'
          }
        }
      })
    ).toThrow('Theme values are invalid');
  });

  it('keeps site SEO defaults localized and validates title templates', () => {
    const payload = fallbackSiteSeo(northstarSiteDefinition);
    const valid = validateSiteSeoPayload(
      {
        schemaVersion: 1,
        indexingEditable: true,
        siteNameEditable: true,
        titleTemplateEditable: true,
        defaultDescriptionEditable: true,
        socialDefaultsEditable: true
      },
      northstarSiteDefinition,
      payload
    );
    expect(valid.valid).toBe(true);
    expect(payload.localizations.de.siteName).toBe('Northstar');

    const invalid = validateSiteSeoPayload(
      {
        schemaVersion: 1,
        indexingEditable: true,
        siteNameEditable: true,
        titleTemplateEditable: true,
        defaultDescriptionEditable: true,
        socialDefaultsEditable: true
      },
      northstarSiteDefinition,
      {
        ...payload,
        localizations: {
          ...payload.localizations,
          en: {
            ...payload.localizations.en,
            titleTemplate: '{unknown}'
          }
        }
      }
    );
    expect(invalid.valid).toBe(false);
    expect(invalid.issues).toContainEqual(
      expect.objectContaining({ code: 'invalid_title_template' })
    );
  });

  it('treats malformed persisted presentation values as invalid instead of throwing', () => {
    expect(
      validateBrandProfilePayload(
        northstarSiteDefinition.brand,
        northstarSiteDefinition,
        null as never
      ).valid
    ).toBe(false);
    expect(
      validateThemePayload(northstarSiteDefinition.theme, {
        schemaVersion: 1,
        values: null
      } as never).valid
    ).toBe(false);
    expect(
      validateSiteSeoPayload(
        northstarSiteDefinition.seo,
        northstarSiteDefinition,
        { schemaVersion: 1, localizations: null } as never
      ).valid
    ).toBe(false);
  });

  it('preserves compatible values while definitions or locales expand', () => {
    const brand = normalizeBrandProfilePayload(
      northstarSiteDefinition.brand,
      northstarSiteDefinition,
      {
        ...fallbackBrandProfile(northstarSiteDefinition),
        media: {
          'public-logo': {
            mediaId: 'asset-one',
            decorative: false,
            alt: { en: 'Northstar' }
          }
        }
      }
    );
    expect(brand.media['public-logo']).toMatchObject({
      mediaId: 'asset-one',
      alt: { en: 'Northstar', de: '' }
    });

    const seo = normalizeSiteSeoPayload(northstarSiteDefinition, {
      schemaVersion: 1,
      indexingEnabled: false,
      localizations: {
        en: {
          siteName: 'Managed Northstar',
          titleTemplate: '{title} · {site}',
          defaultDescription: 'Managed description',
          defaultSocialTitle: 'Managed social title',
          defaultSocialDescription: 'Managed social description'
        }
      }
    });
    expect(seo.indexingEnabled).toBe(false);
    expect(seo.localizations.en.siteName).toBe('Managed Northstar');
    expect(seo.localizations.de.siteName).toBe('Northstar');
  });

  it('applies global SEO and brand fallbacks to metadata and structured data', () => {
    const page = {
      ...pages[0],
      seo: {
        ...pages[0].seo,
        title: '',
        description: '',
        socialTitle: '',
        socialDescription: '',
        socialImage: ''
      }
    };
    const siteSeo = {
      ...fallbackSiteSeo(northstarSiteDefinition),
      indexingEnabled: false,
      localizations: {
        en: {
          siteName: 'Northstar Notes',
          titleTemplate: '{title} · {site}',
          defaultDescription: 'A global description.',
          defaultSocialTitle: 'Northstar social',
          defaultSocialDescription: 'A global social description.'
        },
        de: {
          siteName: 'Northstar',
          titleTemplate: '{title}',
          defaultDescription: '',
          defaultSocialTitle: 'Northstar',
          defaultSocialDescription: ''
        }
      }
    } as const;
    const brand = {
      organization: {
        name: 'Northstar Managed',
        countryCode: 'DE',
        contactType: 'support'
      },
      media: {
        'organization-logo': {
          role: 'organization-logo',
          path: '/media/organization',
          width: 512,
          height: 256,
          alt: 'Northstar Managed',
          decorative: false,
          fallback: false
        },
        'default-social-image': {
          role: 'default-social-image',
          path: '/media/social',
          width: 1200,
          height: 630,
          alt: 'Northstar social preview',
          decorative: false,
          fallback: false
        }
      }
    } as const;

    const metadata = resolveSeo(page, [], {
      site: northstarSiteDefinition,
      primaryLocale: 'en',
      brand,
      siteSeo,
      siteUrl: 'https://northstar.example'
    });
    expect(metadata).toMatchObject({
      title: 'Make progress legible. · Northstar Notes',
      description: 'A global description.',
      socialTitle: 'Northstar social',
      socialDescription: 'A global social description.',
      socialImageAlt: 'Northstar social preview',
      noindex: true
    });
    expect(metadata.socialImage).toContain('/media/social');

    const graph = structuredData(
      page,
      'en',
      {},
      {
        site: northstarSiteDefinition,
        brand,
        siteSeo,
        siteUrl: 'https://northstar.example'
      }
    )['@graph'];
    expect(graph[0]).toMatchObject({
      name: 'Northstar Managed',
      logo: {
        url: expect.stringContaining('/media/organization'),
        width: 512,
        height: 256
      },
      address: { addressCountry: 'DE' },
      contactPoint: { contactType: 'support' }
    });
    expect(graph[1]).toMatchObject({ name: 'Northstar Notes' });

    const presentation = resolveSeoPresentation(page, [], {
      site: northstarSiteDefinition,
      primaryLocale: 'en',
      organization: {},
      brand,
      siteSeo,
      siteUrl: 'https://northstar.example'
    });
    expect(presentation.metadata).toEqual(metadata);
    expect(presentation.structuredData).toEqual(
      structuredData(
        page,
        'en',
        {},
        {
          site: northstarSiteDefinition,
          brand,
          siteSeo,
          siteUrl: 'https://northstar.example'
        }
      )
    );
  });

  it('stamps display params on brand issues', () => {
    const socialRole = defaultBrandProfileDefinition.roles.find(
      (role) => role.id === 'default-social-image'
    )!;

    expect(
      validateBrandMediaAsset(socialRole, {
        mimeType: 'image/svg+xml',
        width: 1200,
        height: 630
      })
    ).toContainEqual(
      expect.objectContaining({
        code: 'unsupported_media_type',
        params: { mimeType: 'image/svg+xml' }
      })
    );
    expect(
      validateBrandMediaAsset(socialRole, {
        mimeType: 'image/jpeg',
        width: 300,
        height: 158
      })
    ).toContainEqual(
      expect.objectContaining({
        code: 'media_too_small',
        params: { width: 600, height: 315 }
      })
    );

    const fallback = fallbackBrandProfile(northstarSiteDefinition);
    const result = validateBrandProfilePayload(
      defaultBrandProfileDefinition,
      northstarSiteDefinition,
      {
        ...fallback,
        media: {
          // @ts-expect-error A role the brand does not declare, on purpose.
          'example-logo': {
            mediaId: 'asset-one',
            decorative: false,
            alt: { en: 'Example', de: 'Beispiel' }
          },
          'public-logo': {
            mediaId: '',
            decorative: false,
            alt: { en: 'Northstar', de: 'Northstar' }
          }
        }
      }
    );
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        code: 'unknown_media_role',
        params: { label: 'example-logo' }
      })
    );
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        code: 'invalid_media_id',
        params: { label: 'Public logo' }
      })
    );

    const missing = validateBrandProfilePayload(
      defaultBrandProfileDefinition,
      northstarSiteDefinition,
      fallback
    );
    expect(missing.issues).toContainEqual(
      expect.objectContaining({
        code: 'using_static_fallback',
        params: { label: 'Public logo' }
      })
    );
  });

  it('stamps display params on theme issues', () => {
    const definition = createBaseThemeDefinition({
      siteId: 'northstar',
      include: ['color.background', 'color.text']
    });

    const unknown = validateThemePayload(definition, {
      schemaVersion: 1,
      values: {
        'color.background': { light: '#ffffff', dark: '#16151a' },
        'color.text': { light: '#ffffff', dark: '#f4f1f7' },
        'color.unknown': { light: '#ffffff', dark: '#000000' }
      }
    });
    expect(unknown.issues).toContainEqual(
      expect.objectContaining({
        code: 'unknown_token',
        params: { label: 'color.unknown', tokenId: 'color.unknown' }
      })
    );

    const missing = validateThemePayload(definition, {
      schemaVersion: 1,
      values: {}
    });
    expect(missing.issues).toContainEqual(
      expect.objectContaining({
        code: 'missing_token',
        params: { label: 'Body text', tokenId: 'color.text' }
      })
    );

    const contrast = validateThemePayload(definition, {
      schemaVersion: 1,
      values: {
        'color.background': { light: '#ffffff', dark: '#16151a' },
        'color.text': { light: '#ffffff', dark: '#f4f1f7' }
      }
    });
    expect(contrast.issues).toContainEqual(
      expect.objectContaining({
        code: 'insufficient_contrast',
        params: {
          label: 'Body text',
          tokenId: 'color.text',
          ratio: 1,
          minimum: 4.5
        }
      })
    );
  });

  it('stamps display params on search engine issues', () => {
    const definition = northstarSiteDefinition.seo!;
    const payload = fallbackSiteSeo(northstarSiteDefinition);

    const missing = validateSiteSeoPayload(
      definition,
      northstarSiteDefinition,
      {
        ...payload,
        localizations: { en: payload.localizations.en }
      }
    );
    expect(missing.issues).toContainEqual(
      expect.objectContaining({
        code: 'missing_localization',
        params: { language: 'de' }
      })
    );

    const invalid = validateSiteSeoPayload(
      definition,
      northstarSiteDefinition,
      {
        ...payload,
        localizations: {
          ...payload.localizations,
          en: {
            ...payload.localizations.en,
            defaultDescription: 'x'.repeat(501)
          }
        }
      }
    );
    expect(invalid.issues).toContainEqual(
      expect.objectContaining({
        code: 'invalid_plain_text',
        params: { label: 'defaultDescription', maximum: 500 }
      })
    );
  });
});
