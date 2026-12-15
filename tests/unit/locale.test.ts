import { describe, expect, it } from 'vitest';
import {
  normalizeLocaleCode,
  preferredLocale
} from '@carlinacms/sveltekit/server/locale';

describe('preferredLocale', () => {
  it('uses a saved explicit choice', () => {
    expect(preferredLocale('en', 'de-DE,de;q=0.9')).toBe('en');
    expect(preferredLocale('de', 'en-US,en;q=0.9')).toBe('de');
  });
  it('uses German only when it is the browser preference', () => {
    expect(preferredLocale(undefined, 'de-DE,de;q=0.9,en;q=0.8')).toBe('de');
    expect(preferredLocale(undefined, 'en-US,en;q=0.9,de;q=0.8')).toBe('en');
  });
  it('defaults every other or missing language to English', () => {
    expect(preferredLocale(undefined, 'fr-FR,fr;q=0.9')).toBe('en');
    expect(preferredLocale(undefined, null)).toBe('en');
  });
  it('ignores invalid quality weights instead of letting them outrank valid preferences', () => {
    expect(preferredLocale(undefined, 'de;q=2,en;q=0.8')).toBe('en');
    expect(preferredLocale(undefined, 'de;q=-1,en;q=0.8')).toBe('en');
  });
});

describe('locale registry validation', () => {
  it('normalizes valid BCP-47 codes to the immutable lowercase URL form', () => {
    expect(normalizeLocaleCode('PT_br')).toBe('pt-br');
    expect(normalizeLocaleCode('zh-Hans')).toBe('zh-hans');
    expect(normalizeLocaleCode('not a locale')).toBeNull();
  });

  it('negotiates any configured locale and ignores drafts', () => {
    const available = [
      {
        code: 'en',
        englishName: 'English',
        nativeName: 'English',
        direction: 'ltr' as const,
        ogLocale: 'en_GB',
        status: 'active' as const,
        sortOrder: 0
      },
      {
        code: 'fr',
        englishName: 'French',
        nativeName: 'Français',
        direction: 'ltr' as const,
        ogLocale: 'fr_FR',
        status: 'active' as const,
        sortOrder: 1
      },
      {
        code: 'ar',
        englishName: 'Arabic',
        nativeName: 'العربية',
        direction: 'rtl' as const,
        ogLocale: 'ar_AR',
        status: 'draft' as const,
        sortOrder: 2
      }
    ];
    expect(preferredLocale(undefined, 'fr-FR,fr;q=0.9', available, 'en')).toBe(
      'fr'
    );
    expect(preferredLocale('ar', 'ar', available, 'en')).toBe('en');
  });
});
