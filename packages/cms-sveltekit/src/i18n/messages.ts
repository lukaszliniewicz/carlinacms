import type { LocaleCode } from '@carlinacms/core/content-types';
import { coreLocaleMessageKeys } from '@carlinacms/core/message-keys';

export const localeMessageKeys = [...coreLocaleMessageKeys] as const;

export type LocaleMessageKey = (typeof localeMessageKeys)[number];
export type LocaleMessages = Record<LocaleMessageKey, string> &
  Partial<Record<string, string>>;

const en: LocaleMessages = {
  language: 'Language',
  languages: 'Languages',
  current: 'Current',
  switchTo: 'Switch to {language}',
  home: 'Home',
  homeAria: 'Website home',
  primaryNavigation: 'Primary navigation',
  mobileNavigation: 'Mobile primary navigation',
  menu: 'Menu',
  explore: 'Explore',
  legalInformation: 'Legal information',
  information: 'Information',
  creditPending: 'Image credit awaiting confirmation',
  translationReview: 'Translation awaiting human review',
  pageNotFound: 'Page not found.',
  translationAwaitingReview: 'Translation awaiting human review',
  managedPageSection: 'Managed page section',
  newBlock: 'New',
  photoGallery: 'Photo gallery',
  newSource: 'New source',
  newTarget: 'New target',
  searchPreview: 'Search preview',
  languageMenu: 'Choose language',
  mediaViewer: 'Media viewer',
  closeMediaViewer: 'Close media viewer',
  previousMedia: 'Previous media item',
  nextMedia: 'Next media item',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  resetZoom: 'Reset zoom',
  mediaZoomControls: 'Media zoom controls',
  mediaPosition: '{current} of {total}',
  copyCode: 'Copy code',
  copiedCode: 'Copied',
  enlargeDiagram: 'Enlarge diagram',
  renderingDiagram: 'Rendering diagram…',
  diagramRenderError:
    'The diagram could not be rendered. Its source is shown instead.',
  skipToContent: 'Skip to content',
  footerNavigation: 'Footer navigation',
  themeUseLight: 'Use light theme',
  themeUseDark: 'Use dark theme',
  themeUseSystem: 'Use system theme'
};

const de: LocaleMessages = {
  language: 'Sprache',
  languages: 'Sprachen',
  current: 'Aktuell',
  switchTo: 'Zu {language} wechseln',
  home: 'Startseite',
  homeAria: 'Startseite der Website',
  primaryNavigation: 'Hauptnavigation',
  mobileNavigation: 'Mobile Hauptnavigation',
  menu: 'Menü',
  explore: 'Entdecken',
  legalInformation: 'Rechtliche Informationen',
  information: 'Informationen',
  creditPending: 'Bildnachweis noch zu bestätigen',
  translationReview: 'Übersetzung in redaktioneller Prüfung',
  pageNotFound: 'Seite nicht gefunden.',
  translationAwaitingReview: 'Übersetzung wartet auf redaktionelle Prüfung',
  managedPageSection: 'Verwalteter Seitenbereich',
  newBlock: 'Neu',
  photoGallery: 'Fotogalerie',
  newSource: 'Neue Quelle',
  newTarget: 'Neues Ziel',
  searchPreview: 'Suchvorschau',
  languageMenu: 'Sprache wählen',
  mediaViewer: 'Medienansicht',
  closeMediaViewer: 'Medienansicht schließen',
  previousMedia: 'Vorheriges Medium',
  nextMedia: 'Nächstes Medium',
  zoomIn: 'Vergrößern',
  zoomOut: 'Verkleinern',
  resetZoom: 'Zoom zurücksetzen',
  mediaZoomControls: 'Medien-Zoomsteuerung',
  mediaPosition: '{current} von {total}',
  copyCode: 'Code kopieren',
  copiedCode: 'Kopiert',
  enlargeDiagram: 'Diagramm vergrößern',
  renderingDiagram: 'Diagramm wird gerendert…',
  diagramRenderError:
    'Das Diagramm konnte nicht gerendert werden. Stattdessen wird der Quelltext angezeigt.',
  skipToContent: 'Zum Inhalt springen',
  footerNavigation: 'Fußzeilennavigation',
  themeUseLight: 'Helles Design verwenden',
  themeUseDark: 'Dunkles Design verwenden',
  themeUseSystem: 'Systemdesign verwenden'
};

export const defaultLocaleMessages: Record<string, LocaleMessages> = { en, de };

export function fallbackLocaleMessages(
  locale: LocaleCode,
  fallbackLocale = 'en'
): LocaleMessages {
  const messages = (defaultLocaleMessages[locale] ??
    defaultLocaleMessages[fallbackLocale]) as LocaleMessages | undefined;
  if (!messages)
    throw new Error(
      `No built-in interface-message catalog exists for fallback locale "${fallbackLocale}".`
    );
  return messages;
}

export function interpolateMessage(
  template: string,
  values: Record<string, string>
) {
  return template.replace(
    /\{([a-zA-Z0-9_]+)\}/g,
    (_match, key: string) => values[key] ?? ''
  );
}

export function contentRendererLabels(messages: LocaleMessages) {
  return {
    lightboxLabels: {
      viewer: messages.mediaViewer,
      close: messages.closeMediaViewer,
      previous: messages.previousMedia,
      next: messages.nextMedia,
      zoomIn: messages.zoomIn,
      zoomOut: messages.zoomOut,
      resetZoom: messages.resetZoom,
      zoomControls: messages.mediaZoomControls,
      itemPosition: (current: number, total: number) =>
        interpolateMessage(messages.mediaPosition, {
          current: String(current),
          total: String(total)
        })
    },
    codeLabels: {
      copy: messages.copyCode,
      copied: messages.copiedCode
    },
    diagramLabels: {
      expand: messages.enlargeDiagram,
      loading: messages.renderingDiagram,
      error: messages.diagramRenderError
    }
  };
}

/**
 * The theme toggle's labels in the page's language: each names the theme the
 * next press switches to, as `ThemeToggle` expects.
 */
export function themeToggleLabels(messages: LocaleMessages) {
  return {
    system: messages.themeUseLight,
    light: messages.themeUseDark,
    dark: messages.themeUseSystem
  };
}

export function missingLocaleMessageKeys(
  payload: Partial<LocaleMessages> | null | undefined,
  requiredKeys: readonly string[] = localeMessageKeys
) {
  const messages = payload as Record<string, unknown> | null | undefined;
  return requiredKeys.filter((key) => !String(messages?.[key] ?? '').trim());
}

export function mergeMissingLocaleMessages(
  payload: Readonly<Record<string, string | undefined>>,
  defaults: Readonly<Record<string, string>>
) {
  const messages: Record<string, string> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (value !== undefined) messages[key] = value;
  }
  const addedKeys: string[] = [];
  for (const [key, value] of Object.entries(defaults)) {
    if (String(messages[key] ?? '').trim()) continue;
    messages[key] = value;
    addedKeys.push(key);
  }
  return { messages, addedKeys };
}
