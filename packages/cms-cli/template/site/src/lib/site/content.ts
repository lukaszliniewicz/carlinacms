import type {
  CorePageContent,
  Locale,
  NavItem
} from '@carlinacms/core/content-types';

type SitePage = CorePageContent<string>;

const seedPrefix = '__SITE_SEED_PREFIX__';
const updatedAt = '2026-07-25T00:00:00.000Z';

function page(
  locale: Locale,
  slug: string,
  h1: string,
  introduction: string,
  bodyHtml: string,
  description: string,
  options: Partial<SitePage> = {}
): SitePage {
  const key = slug || 'home';
  return {
    id: `${seedPrefix}-${key}-${locale}`,
    seedKey: `page:${key}`,
    pageGroupId: `${seedPrefix}-group-${key}`,
    locale,
    slug,
    kind: 'standard',
    status: 'published',
    translationStatus: 'current',
    sourcePageId: locale === 'pl' ? `${seedPrefix}-${key}-en` : undefined,
    sourceRevisionNumber: locale === 'pl' ? 1 : undefined,
    h1,
    introduction,
    bodyHtml,
    seo: {
      title: `${h1} | __SITE_NAME__`,
      description,
      socialImage: '/mark.svg',
      socialImageAlt: '__SITE_NAME__'
    },
    updatedAt,
    publishedAt: updatedAt,
    lockVersion: 1,
    ...options
  };
}

export const pages: SitePage[] = [
  page(
    'en',
    '',
    'A clear place to begin.',
    'This multilingual starter keeps presentation site-owned while CarlinaCMS supplies the durable content foundation.',
    '<h2 data-block-id="home-start">Shape this site in code</h2><p>Replace this composition, visual system, and copy with the implementation you need. Keep reusable behavior in packages and brand-specific decisions here.</p>',
    'A multilingual CarlinaCMS starter ready for a custom site implementation.'
  ),
  page(
    'pl',
    '',
    'Dobre miejsce na początek.',
    'Ten wielojęzyczny starter pozostawia prezentację po stronie witryny, a CarlinaCMS zapewnia trwałą podstawę treści.',
    '<h2 data-block-id="home-start">Kształtuj witrynę w kodzie</h2><p>Zastąp tę kompozycję, styl i tekst właściwą implementacją. Zachowaj funkcje wielokrotnego użytku w pakietach, a decyzje marki tutaj.</p>',
    'Wielojęzyczny starter CarlinaCMS gotowy do stworzenia własnej witryny.'
  ),
  page(
    'en',
    'about',
    'About this implementation',
    'The site repository is deliberately small and explicit.',
    '<p data-block-id="about-boundary">Routes, layout, styles, assets, configuration, and deployment belong here. Engine and reusable module source do not.</p>',
    'How this CarlinaCMS implementation separates site and platform ownership.'
  ),
  page(
    'pl',
    'o-stronie',
    'O tej implementacji',
    'Repozytorium witryny jest celowo małe i czytelne.',
    '<p data-block-id="about-boundary">Trasy, układ, style, zasoby, konfiguracja i wdrożenie należą tutaj. Kod silnika i modułów wielokrotnego użytku — nie.</p>',
    'Jak ta implementacja CarlinaCMS rozdziela odpowiedzialność witryny i platformy.',
    {
      seedKey: 'page:about',
      pageGroupId: '__SITE_SEED_PREFIX__-group-about',
      sourcePageId: '__SITE_SEED_PREFIX__-about-en'
    }
  )
];

export const navigation: NavItem[] = [
  {
    id: 'nav-en-home',
    translationGroupId: 'nav-home',
    locale: 'en',
    area: 'primary',
    label: 'Home',
    href: '/en',
    order: 0
  },
  {
    id: 'nav-en-about',
    translationGroupId: 'nav-about',
    locale: 'en',
    area: 'primary',
    label: 'About',
    href: '/en/about',
    order: 1
  },
  {
    id: 'nav-pl-home',
    translationGroupId: 'nav-home',
    locale: 'pl',
    area: 'primary',
    label: 'Start',
    href: '/pl',
    order: 0
  },
  {
    id: 'nav-pl-about',
    translationGroupId: 'nav-about',
    locale: 'pl',
    area: 'primary',
    label: 'O stronie',
    href: '/pl/o-stronie',
    order: 1
  }
];

export const settings: Record<string, Record<string, unknown>> = {
  en: {
    siteName: '__SITE_NAME__',
    footerText: 'A custom site built on CarlinaCMS.'
  },
  pl: {
    siteName: '__SITE_NAME__',
    footerText: 'Własna witryna zbudowana na CarlinaCMS.'
  }
};

export function pageByKind(locale: Locale, kind: string) {
  return pages.find(
    (candidate) => candidate.locale === locale && candidate.kind === kind
  );
}

export function pageBySlug(locale: Locale, slug: string) {
  return pages.find(
    (candidate) => candidate.locale === locale && candidate.slug === slug
  );
}
