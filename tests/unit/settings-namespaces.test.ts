import { describe, expect, it } from 'vitest';
import {
  createFlatSettingsAdapter,
  defineSettingsNamespace,
  readSettingsNamespace
} from '@carlinacms/core/settings';
import { contactSettingsNamespace } from '@carlinacms/module-contact/settings';
import {
  defaultNewsConfiguration,
  legacyNewsConfigurationFields,
  readNewsConfiguration,
  withLegacyNewsConfiguration
} from '@carlinacms/module-news/configuration';

describe('typed settings namespaces', () => {
  it('reads one typed namespace from the legacy flat payload', () => {
    const contact = readSettingsNamespace(
      {
        contactName: 'Example',
        contactEmail: 'hello@example.org',
        homepageDesktopMenu: 'tiles'
      },
      contactSettingsNamespace
    );
    expect(contact).toEqual({
      contactName: 'Example',
      contactEmail: 'hello@example.org'
    });
  });

  it('rejects duplicate namespace IDs and overlapping flat keys', () => {
    const first = defineSettingsNamespace<{ shared?: string }>('first', [
      'shared'
    ]);
    const duplicateId = defineSettingsNamespace<{ other?: string }>('first', [
      'other'
    ]);
    const duplicateKey = defineSettingsNamespace<{ shared?: string }>(
      'second',
      ['shared']
    );
    expect(() => createFlatSettingsAdapter([first, duplicateId])).toThrow(
      'Duplicate settings namespace ID "first"'
    );
    expect(() => createFlatSettingsAdapter([first, duplicateKey])).toThrow(
      'Settings key "shared" belongs to more than one namespace'
    );
  });
});

describe('News configuration adapter', () => {
  it('owns legacy newsEnabled/newsSlug storage mapping', () => {
    expect(readNewsConfiguration(undefined)).toEqual(defaultNewsConfiguration);
    expect(
      readNewsConfiguration({ newsEnabled: false, newsSlug: ' Updates ' })
    ).toEqual({
      enabled: false,
      slug: 'updates'
    });
    expect(
      legacyNewsConfigurationFields({ enabled: true, slug: 'Stories' })
    ).toEqual({
      newsEnabled: true,
      newsSlug: 'stories'
    });
    expect(
      withLegacyNewsConfiguration(
        { primaryLocale: 'en' },
        { enabled: false, slug: 'journal' }
      )
    ).toEqual({
      primaryLocale: 'en',
      newsEnabled: false,
      newsSlug: 'journal'
    });
  });
});
