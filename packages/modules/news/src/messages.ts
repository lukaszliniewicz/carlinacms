export const newsLocaleMessageKeys = [
  'news',
  'newsIntroduction',
  'readArticle',
  'publishedOn',
  'byAuthor',
  'olderArticles',
  'noArticles'
] as const;

export type NewsLocaleMessageKey = (typeof newsLocaleMessageKeys)[number];
export type NewsLocaleMessages = Record<NewsLocaleMessageKey, string>;

export const defaultNewsLocaleMessages: Record<string, NewsLocaleMessages> = {
  en: {
    news: 'News',
    newsIntroduction: 'Updates, ideas and stories from the organization.',
    readArticle: 'Read article',
    publishedOn: 'Published {date}',
    byAuthor: 'by {name}',
    olderArticles: 'Older articles',
    noArticles: 'No news has been published yet.'
  },
  de: {
    news: 'Aktuelles',
    newsIntroduction:
      'Neuigkeiten, Ideen und Geschichten aus der Organisation.',
    readArticle: 'Artikel lesen',
    publishedOn: 'Veröffentlicht am {date}',
    byAuthor: 'von {name}',
    olderArticles: 'Ältere Artikel',
    noArticles: 'Es wurden noch keine Nachrichten veröffentlicht.'
  },
  pl: {
    news: 'Aktualności',
    newsIntroduction:
      'Lokalne inspiracje, praktyczne wskazówki i wieści z okolicy.',
    readArticle: 'Czytaj dalej',
    publishedOn: 'Opublikowano {date}',
    byAuthor: 'tekst: {name}',
    olderArticles: 'Starsze artykuły',
    noArticles: 'Nie opublikowano jeszcze żadnych artykułów.'
  }
};

export function fallbackNewsLocaleMessages(
  locale: string,
  fallbackLocale = 'en'
): NewsLocaleMessages {
  const messages =
    defaultNewsLocaleMessages[locale] ??
    defaultNewsLocaleMessages[fallbackLocale];
  if (!messages) {
    throw new Error(
      `No built-in News message catalog exists for fallback locale "${fallbackLocale}".`
    );
  }
  return messages;
}

export function withNewsLocaleMessages<
  T extends Record<string, string | undefined>
>(messages: T, locale: string, fallbackLocale = 'en'): T & NewsLocaleMessages {
  return {
    ...fallbackNewsLocaleMessages(locale, fallbackLocale),
    ...messages
  };
}
