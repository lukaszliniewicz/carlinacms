import type {
  CorePageContent,
  LocaleCode,
  NavItem
} from '@carlinacms/core/content-types';
import { serializeDataBlock } from '@carlinacms/core/data-blocks';
import { northstarCallToActionBlock } from './blocks';
import { featureStructuredContent } from './features';
import { withPageIntro } from './page-intro';

type ReferencePage = CorePageContent<string>;

const updatedAt = '2026-07-25T00:00:00.000Z';

const callToAction = (values: Record<string, unknown>) =>
  serializeDataBlock({
    kind: northstarCallToActionBlock.kind,
    schemaVersion: northstarCallToActionBlock.schemaVersion,
    values,
    blockId: 'features-call-to-action'
  });

function page(
  locale: LocaleCode,
  slug: string,
  h1: string,
  introduction: string,
  bodyHtml: string,
  description: string,
  options: Partial<ReferencePage> = {}
): ReferencePage {
  const key = slug || 'home';
  return {
    id: `northstar-${key}-${locale}`,
    seedKey: `page:${key}`,
    pageGroupId: `northstar-group-${key}`,
    locale,
    slug,
    kind: 'standard',
    status: 'published',
    translationStatus: 'current',
    sourcePageId: locale === 'de' ? `northstar-${key}-en` : undefined,
    sourceRevisionNumber: locale === 'de' ? 1 : undefined,
    h1,
    introduction,
    bodyHtml,
    seo: {
      title: `${h1} | Northstar`,
      description,
      socialImage: '/social-card.svg',
      socialImageAlt:
        locale === 'de'
          ? 'Northstar — ruhige Projektnotizen für fokussierte Teams'
          : 'Northstar — calm project notes for focused teams'
    },
    updatedAt,
    publishedAt: updatedAt,
    lockVersion: 1,
    ...options
  };
}

export const pages: ReferencePage[] = [
  page(
    'en',
    '',
    'Make progress legible.',
    'Northstar gives small teams one calm place for project notes, decisions, and next steps.',
    `<section data-block-id="home-principle"><h2>Less status theatre. More useful context.</h2><p>Write down what changed, why it matters, and what should happen next. Northstar keeps the record compact enough to read and structured enough to reuse.</p></section><blockquote data-block-id="home-quote"><p>Good project memory should reduce meetings, not create another inbox.</p></blockquote>`,
    'Northstar is a calm, multilingual home for project notes, decisions, and next steps.',
    {
      structuredContent: withPageIntro('en', undefined, {
        href: '/en/features',
        label: 'Explore the features'
      })
    }
  ),
  page(
    'de',
    '',
    'Fortschritt verständlich machen.',
    'Northstar bietet kleinen Teams einen ruhigen Ort für Projektnotizen, Entscheidungen und nächste Schritte.',
    `<section data-block-id="home-principle"><h2>Weniger Statusrituale. Mehr nützlicher Kontext.</h2><p>Halten Sie fest, was sich geändert hat, warum es wichtig ist und was als Nächstes passieren soll. Northstar bleibt kompakt genug zum Lesen und strukturiert genug zur Wiederverwendung.</p></section><blockquote data-block-id="home-quote"><p>Ein gutes Projektgedächtnis sollte Meetings reduzieren und nicht noch einen Posteingang schaffen.</p></blockquote>`,
    'Northstar ist ein ruhiger, mehrsprachiger Ort für Projektnotizen, Entscheidungen und nächste Schritte.',
    {
      structuredContent: withPageIntro('de', undefined, {
        href: '/de/funktionen',
        label: 'Funktionen ansehen'
      })
    }
  ),
  page(
    'en',
    'features',
    'A small system with a long memory.',
    'Three deliberate capabilities cover the work most teams lose between meetings.',
    `<p data-block-id="features-intro">Northstar is intentionally narrow. It preserves the information that helps a project move without asking the team to maintain a second project.</p>${callToAction({ heading: 'Try it with one team', text: 'Northstar works best when one team keeps its decisions there for a month.', link: { href: '/en', label: 'Start from the overview' }, tone: 'accent' })}<p data-block-id="features-outro">The feature grid belongs to this application. Its layout stays in site code while CarlinaCMS stores its declared content.</p>`,
    'Explore Northstar features for durable decisions, calmer updates, and clearer project handoffs.',
    {
      kind: 'feature-overview',
      structuredContent: withPageIntro('en', featureStructuredContent('en'))
    }
  ),
  page(
    'de',
    'funktionen',
    'Ein kleines System mit langem Gedächtnis.',
    'Drei bewusst gewählte Funktionen bewahren das, was zwischen Meetings oft verloren geht.',
    `<p data-block-id="features-intro">Northstar ist bewusst fokussiert. Es bewahrt die Informationen, die ein Projekt voranbringen, ohne dass das Team dafür ein zweites Projekt pflegen muss.</p>${callToAction({ heading: 'Mit einem Team ausprobieren', text: 'Northstar wirkt am besten, wenn ein Team seine Entscheidungen einen Monat lang dort festhält.', link: { href: '/de', label: 'Zur Übersicht' }, tone: 'accent' })}<p data-block-id="features-outro">Die Funktionsübersicht gehört dieser Anwendung. Ihr Layout bleibt im Site-Code; ihre deklarierten Inhalte werden durch CarlinaCMS gespeichert.</p>`,
    'Northstar-Funktionen für nachvollziehbare Entscheidungen, ruhigere Updates und klarere Projektübergaben.',
    {
      seedKey: 'page:features',
      pageGroupId: 'northstar-group-features',
      sourcePageId: 'northstar-features-en',
      kind: 'feature-overview',
      structuredContent: withPageIntro('de', featureStructuredContent('de'))
    }
  ),
  page(
    'en',
    'privacy',
    'Privacy',
    'The reference application demonstrates a standard legal-information page.',
    `<h2 data-block-id="privacy-data">Data handling</h2><p>This example stores no analytics cookies and loads no third-party scripts. A real deployment must replace this text with the policy appropriate to its data flows and jurisdiction.</p>`,
    'Privacy information for the Northstar reference application.',
    {
      structuredContent: withPageIntro('en'),
      seo: {
        title: 'Privacy | Northstar',
        description:
          'Privacy information for the Northstar reference application.',
        socialImage: '/social-card.svg',
        socialImageAlt: 'Northstar'
      }
    }
  ),
  page(
    'de',
    'datenschutz',
    'Datenschutz',
    'Die Referenzanwendung zeigt eine gewöhnliche Seite mit rechtlichen Informationen.',
    `<h2 data-block-id="privacy-data">Datenverarbeitung</h2><p>Dieses Beispiel setzt keine Analyse-Cookies und lädt keine Skripte von Drittanbietern. Eine echte Bereitstellung muss diesen Text durch eine zu ihren Datenflüssen und ihrer Rechtsordnung passende Erklärung ersetzen.</p>`,
    'Datenschutzhinweise für die Northstar-Referenzanwendung.',
    {
      seedKey: 'page:privacy',
      pageGroupId: 'northstar-group-privacy',
      sourcePageId: 'northstar-privacy-en',
      structuredContent: withPageIntro('de'),
      seo: {
        title: 'Datenschutz | Northstar',
        description: 'Datenschutzhinweise für die Northstar-Referenzanwendung.',
        socialImage: '/social-card.svg',
        socialImageAlt: 'Northstar'
      }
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
    id: 'nav-en-features',
    translationGroupId: 'nav-features',
    locale: 'en',
    area: 'primary',
    label: 'Features',
    href: '/en/features',
    order: 1
  },
  {
    id: 'nav-en-privacy',
    translationGroupId: 'nav-privacy',
    locale: 'en',
    area: 'footer',
    label: 'Privacy',
    href: '/en/privacy',
    order: 0
  },
  {
    id: 'nav-de-home',
    translationGroupId: 'nav-home',
    locale: 'de',
    area: 'primary',
    label: 'Start',
    href: '/de',
    order: 0
  },
  {
    id: 'nav-de-features',
    translationGroupId: 'nav-features',
    locale: 'de',
    area: 'primary',
    label: 'Funktionen',
    href: '/de/funktionen',
    order: 1
  },
  {
    id: 'nav-de-privacy',
    translationGroupId: 'nav-privacy',
    locale: 'de',
    area: 'footer',
    label: 'Datenschutz',
    href: '/de/datenschutz',
    order: 0
  }
];

export const settings: Record<string, Record<string, unknown>> = {
  en: {
    siteName: 'Northstar',
    homeIntroduction: pages[0].introduction,
    footerText: 'Calm project notes for focused teams.',
    defaultSocialImage: '/social-card.svg',
    documentationUrl: 'https://example.com/northstar/docs'
  },
  de: {
    siteName: 'Northstar',
    homeIntroduction: pages[1].introduction,
    footerText: 'Ruhige Projektnotizen für fokussierte Teams.',
    defaultSocialImage: '/social-card.svg',
    documentationUrl: 'https://example.com/northstar/docs'
  }
};

export function pageByKind(locale: LocaleCode, kind: string) {
  return pages.find(
    (candidate) => candidate.locale === locale && candidate.kind === kind
  );
}

export function pageBySlug(locale: LocaleCode, slug: string) {
  return pages.find(
    (candidate) => candidate.locale === locale && candidate.slug === slug
  );
}
