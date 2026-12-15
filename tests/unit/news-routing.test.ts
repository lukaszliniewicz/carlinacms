import { describe, expect, it } from 'vitest';
import {
  isNewsModulePath,
  newsArticlePath,
  newsIndexPath,
  normalizeNewsSlug
} from '@carlinacms/module-news/paths';

describe('configurable news routes', () => {
  it('builds index and article URLs from the configured base slug', () => {
    expect(newsIndexPath('en', 'blog')).toBe('/en/blog');
    expect(newsArticlePath('de', 'ein-beitrag', 'blog')).toBe(
      '/de/blog/ein-beitrag'
    );
  });

  it('normalizes invalid values to the backward-compatible default', () => {
    expect(normalizeNewsSlug('Journal-Updates')).toBe('journal-updates');
    expect(normalizeNewsSlug('not valid!')).toBe('news');
  });

  it('recognizes both the configured path and the legacy news path', () => {
    expect(isNewsModulePath('/en/blog/post', 'en', 'blog')).toBe(true);
    expect(isNewsModulePath('/en/news', 'en', 'blog')).toBe(true);
    expect(isNewsModulePath('/en/vision', 'en', 'blog')).toBe(false);
  });
});
