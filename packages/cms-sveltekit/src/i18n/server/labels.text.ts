import { defineInterfaceText } from '../interface-text';

/**
 * Engine-default labels, keyed by the id of the thing they label. The
 * English entries are the exact defaults the engine ships; display
 * translates a label only while it still equals that default, so a
 * label a site declared for itself stays exactly as the site wrote it.
 */
export const labelServerText = defineInterfaceText({
  en: {
    'theme.token.color_background': 'Page background',
    'theme.token.color_surface': 'Raised surface',
    'theme.token.color_text': 'Body text',
    'theme.token.color_muted_text': 'Muted text',
    'theme.token.color_border': 'Borders',
    'theme.token.color_primary': 'Primary',
    'theme.token.color_primary_contrast': 'Primary contrast',
    'theme.token.color_accent': 'Accent',
    'theme.token.color_accent_contrast': 'Accent contrast',
    'theme.token.color_focus': 'Focus indicator',
    'theme.token.color_success': 'Success',
    'theme.token.color_warning': 'Warning',
    'theme.token.color_danger': 'Danger',
    'theme.token.typography_body_font': 'Body font',
    'theme.token.typography_heading_font': 'Heading font',
    'theme.token.typography_base_size': 'Base type size',
    'theme.token.typography_line_height': 'Body line height',
    'theme.token.typography_heading_weight': 'Heading weight',
    'theme.token.typography_scale': 'Type scale',
    'theme.token.shape_border_width': 'Border width',
    'theme.token.shape_radius_small': 'Small radius',
    'theme.token.shape_radius_medium': 'Medium radius',
    'theme.token.shape_radius_large': 'Large radius',
    'theme.font.system_sans': 'System sans serif',
    'theme.font.system_serif': 'System serif',
    'brand.role.public_logo': 'Public logo',
    'brand.role.public_logo_description':
      'The primary logo shown on the public website.',
    'brand.role.admin_logo': 'Administration logo',
    'brand.role.admin_logo_description':
      'The compact logo shown in the editor.',
    'brand.role.organization_logo': 'Organisation logo',
    'brand.role.organization_logo_description':
      'The organisation identity used in search results and formal presentation.',
    'brand.role.dark_logo': 'Dark-background logo',
    'brand.role.dark_logo_description':
      'An optional logo variant intended for dark backgrounds.',
    'brand.role.default_social_image': 'Default sharing image',
    'brand.role.default_social_image_description':
      'The fallback sharing image when a page has no dedicated image.',
    'menu.area.primary': 'Main menu',
    'menu.area.primary_description': 'The main menu of the website.',
    'menu.area.footer': 'Footer menu',
    'menu.area.footer_description': 'Links displayed in the website footer.',
    'revision.first': 'First version',
    'revision.heading': 'Heading',
    'revision.eyebrow': 'Eyebrow',
    'revision.introduction': 'Introduction',
    'revision.body': 'Body',
    'revision.hero': 'Hero image',
    'revision.search': 'Search result',
    'revision.social': 'Sharing',
    'seo.field.default_description': 'Default description',
    'seo.field.default_social_title': 'Default sharing title',
    'seo.field.default_social_description': 'Default sharing description',
    'theme.token.color_background_description':
      'Page background in light and dark presentation.',
    'theme.token.color_surface_description':
      'Raised surface in light and dark presentation.',
    'theme.token.color_text_description':
      'Body text in light and dark presentation.',
    'theme.token.color_muted_text_description':
      'Muted text in light and dark presentation.',
    'theme.token.color_border_description':
      'Borders in light and dark presentation.',
    'theme.token.color_primary_description':
      'Primary in light and dark presentation.',
    'theme.token.color_primary_contrast_description':
      'Primary contrast in light and dark presentation.',
    'theme.token.color_accent_description':
      'Accent in light and dark presentation.',
    'theme.token.color_accent_contrast_description':
      'Accent contrast in light and dark presentation.',
    'theme.token.color_focus_description':
      'Focus indicator in light and dark presentation.',
    'theme.token.color_success_description':
      'Success in light and dark presentation.',
    'theme.token.color_warning_description':
      'Warning in light and dark presentation.',
    'theme.token.color_danger_description':
      'Danger in light and dark presentation.',
    'theme.token.typography_body_font_description':
      'A code-declared font stack installed by the implementation.',
    'theme.token.typography_heading_font_description':
      'A code-declared font stack installed by the implementation.',
    'theme.token.typography_base_size_description':
      'The base type size, within the allowed range.',
    'theme.token.typography_line_height_description':
      'The body line height, within the allowed range.',
    'theme.token.typography_heading_weight_description':
      'The heading weight, within the allowed range.',
    'theme.token.typography_scale_description':
      'The type scale, within the allowed range.',
    'theme.token.shape_border_width_description':
      'The border width, within the allowed range.',
    'theme.token.shape_radius_small_description':
      'The small radius, within the allowed range.',
    'theme.token.shape_radius_medium_description':
      'The medium radius, within the allowed range.',
    'theme.token.shape_radius_large_description':
      'The large radius, within the allowed range.'
  },
  pl: {
    'theme.token.color_background': 'Tło strony',
    'theme.token.color_surface': 'Wyróżniona powierzchnia',
    'theme.token.color_text': 'Tekst podstawowy',
    'theme.token.color_muted_text': 'Tekst przygaszony',
    'theme.token.color_border': 'Ramki',
    'theme.token.color_primary': 'Podstawowy kolor',
    'theme.token.color_primary_contrast': 'Kontrast podstawowy',
    'theme.token.color_accent': 'Akcent',
    'theme.token.color_accent_contrast': 'Kontrast akcentu',
    'theme.token.color_focus': 'Wskaźnik fokusu',
    'theme.token.color_success': 'Sukces',
    'theme.token.color_warning': 'Ostrzeżenie',
    'theme.token.color_danger': 'Niebezpieczeństwo',
    'theme.token.typography_body_font': 'Font tekstu podstawowego',
    'theme.token.typography_heading_font': 'Font nagłówków',
    'theme.token.typography_base_size': 'Podstawowy rozmiar pisma',
    'theme.token.typography_line_height': 'Wysokość wiersza tekstu',
    'theme.token.typography_heading_weight': 'Grubość nagłówków',
    'theme.token.typography_scale': 'Skala pisma',
    'theme.token.shape_border_width': 'Szerokość ramki',
    'theme.token.shape_radius_small': 'Mały promień',
    'theme.token.shape_radius_medium': 'Średni promień',
    'theme.token.shape_radius_large': 'Duży promień',
    'theme.font.system_sans': 'Systemowy font bezszeryfowy',
    'theme.font.system_serif': 'Systemowy font szeryfowy',
    'brand.role.public_logo': 'Logo publiczne',
    'brand.role.public_logo_description':
      'Główne logo wyświetlane w publicznej witrynie.',
    'brand.role.admin_logo': 'Logo administracji',
    'brand.role.admin_logo_description':
      'Kompaktowe logo wyświetlane w edytorze.',
    'brand.role.organization_logo': 'Logo organizacji',
    'brand.role.organization_logo_description':
      'Tożsamość organizacji używana w wynikach wyszukiwania i oficjalnej prezentacji.',
    'brand.role.dark_logo': 'Logo na ciemne tło',
    'brand.role.dark_logo_description':
      'Opcjonalny wariant logo przeznaczony na ciemne tła.',
    'brand.role.default_social_image': 'Domyślny obraz do udostępniania',
    'brand.role.default_social_image_description':
      'Domyślny obraz udostępniania, gdy strona nie ma własnego obrazu.',
    'menu.area.primary': 'Menu główne',
    'menu.area.primary_description': 'Główne menu witryny.',
    'menu.area.footer': 'Menu stopki',
    'menu.area.footer_description': 'Linki wyświetlane w stopce witryny.',
    'revision.first': 'Pierwsza wersja',
    'revision.heading': 'Nagłówek strony',
    'revision.eyebrow': 'Nadtytuł',
    'revision.introduction': 'Wprowadzenie',
    'revision.body': 'Treść strony',
    'revision.hero': 'Obraz główny',
    'revision.search': 'Wynik wyszukiwania',
    'revision.social': 'Udostępnianie',
    'seo.field.default_description': 'Domyślny opis',
    'seo.field.default_social_title': 'Domyślny tytuł do udostępniania',
    'seo.field.default_social_description': 'Domyślny opis do udostępniania',
    'theme.token.color_background_description':
      'Tło strony w jasnej i ciemnej prezentacji.',
    'theme.token.color_surface_description':
      'Wyróżniona powierzchnia w jasnej i ciemnej prezentacji.',
    'theme.token.color_text_description':
      'Tekst podstawowy w jasnej i ciemnej prezentacji.',
    'theme.token.color_muted_text_description':
      'Tekst przygaszony w jasnej i ciemnej prezentacji.',
    'theme.token.color_border_description':
      'Ramki w jasnej i ciemnej prezentacji.',
    'theme.token.color_primary_description':
      'Podstawowy kolor w jasnej i ciemnej prezentacji.',
    'theme.token.color_primary_contrast_description':
      'Kontrast podstawowy w jasnej i ciemnej prezentacji.',
    'theme.token.color_accent_description':
      'Akcent w jasnej i ciemnej prezentacji.',
    'theme.token.color_accent_contrast_description':
      'Kontrast akcentu w jasnej i ciemnej prezentacji.',
    'theme.token.color_focus_description':
      'Wskaźnik fokusu w jasnej i ciemnej prezentacji.',
    'theme.token.color_success_description':
      'Sukces w jasnej i ciemnej prezentacji.',
    'theme.token.color_warning_description':
      'Ostrzeżenie w jasnej i ciemnej prezentacji.',
    'theme.token.color_danger_description':
      'Niebezpieczeństwo w jasnej i ciemnej prezentacji.',
    'theme.token.typography_body_font_description':
      'Font zadeklarowany w kodzie witryny.',
    'theme.token.typography_heading_font_description':
      'Font zadeklarowany w kodzie witryny.',
    'theme.token.typography_base_size_description':
      'Podstawowy rozmiar pisma w dozwolonym zakresie.',
    'theme.token.typography_line_height_description':
      'Wysokość wiersza tekstu w dozwolonym zakresie.',
    'theme.token.typography_heading_weight_description':
      'Grubość nagłówków w dozwolonym zakresie.',
    'theme.token.typography_scale_description':
      'Skala pisma w dozwolonym zakresie.',
    'theme.token.shape_border_width_description':
      'Szerokość ramki w dozwolonym zakresie.',
    'theme.token.shape_radius_small_description':
      'Mały promień w dozwolonym zakresie.',
    'theme.token.shape_radius_medium_description':
      'Średni promień w dozwolonym zakresie.',
    'theme.token.shape_radius_large_description':
      'Duży promień w dozwolonym zakresie.'
  },
  de: {
    'theme.token.color_background': 'Seitenhintergrund',
    'theme.token.color_surface': 'Abgesetzte Fläche',
    'theme.token.color_text': 'Fließtext',
    'theme.token.color_muted_text': 'Zurückhaltender Text',
    'theme.token.color_border': 'Rahmen',
    'theme.token.color_primary': 'Primärfarbe',
    'theme.token.color_primary_contrast': 'Primärkontrast',
    'theme.token.color_accent': 'Akzent',
    'theme.token.color_accent_contrast': 'Akzentkontrast',
    'theme.token.color_focus': 'Fokusindikator',
    'theme.token.color_success': 'Erfolg',
    'theme.token.color_warning': 'Warnung',
    'theme.token.color_danger': 'Gefahr',
    'theme.token.typography_body_font': 'Schrift für den Fließtext',
    'theme.token.typography_heading_font': 'Überschriftenschrift',
    'theme.token.typography_base_size': 'Grundschriftgröße',
    'theme.token.typography_line_height': 'Zeilenhöhe des Fließtexts',
    'theme.token.typography_heading_weight': 'Gewicht der Überschriften',
    'theme.token.typography_scale': 'Schriftmaßstab',
    'theme.token.shape_border_width': 'Rahmenstärke',
    'theme.token.shape_radius_small': 'Kleiner Radius',
    'theme.token.shape_radius_medium': 'Mittlerer Radius',
    'theme.token.shape_radius_large': 'Großer Radius',
    'theme.font.system_sans': 'System-Sans-Serif-Schrift',
    'theme.font.system_serif': 'System-Serif-Schrift',
    'brand.role.public_logo': 'Öffentliches Logo',
    'brand.role.public_logo_description':
      'Das Hauptlogo, das auf der öffentlichen Website angezeigt wird.',
    'brand.role.admin_logo': 'Administrationslogo',
    'brand.role.admin_logo_description':
      'Das kompakte Zeichen, das in der Editor-Oberfläche angezeigt wird.',
    'brand.role.organization_logo': 'Organisationslogo',
    'brand.role.organization_logo_description':
      'Die Identität der Organisation, die in den Suchergebnissen und in der formellen Darstellung verwendet wird.',
    'brand.role.dark_logo': 'Logo für dunklen Hintergrund',
    'brand.role.dark_logo_description':
      'Eine optionale Logo-Variante für dunkle Hintergründe.',
    'brand.role.default_social_image': 'Standardbild zum Teilen',
    'brand.role.default_social_image_description':
      'Das Standardbild zum Teilen, wenn eine Seite kein eigenes Bild hat.',
    'menu.area.primary': 'Hauptmenü',
    'menu.area.primary_description': 'Das Hauptmenü der Website.',
    'menu.area.footer': 'Fußzeilenmenü',
    'menu.area.footer_description':
      'Links, die in der Fußzeile der Website angezeigt werden.',
    'revision.first': 'Erste Version',
    'revision.heading': 'Seitenüberschrift',
    'revision.eyebrow': 'Dachzeile',
    'revision.introduction': 'Einleitung',
    'revision.body': 'Seitentext',
    'revision.hero': 'Titelbild',
    'revision.search': 'Suchergebnis',
    'revision.social': 'Teilen',
    'seo.field.default_description': 'Standardbeschreibung',
    'seo.field.default_social_title': 'Standardtitel zum Teilen',
    'seo.field.default_social_description': 'Standardbeschreibung zum Teilen',
    'theme.token.color_background_description':
      'Seitenhintergrund in heller und dunkler Darstellung.',
    'theme.token.color_surface_description':
      'Abgesetzte Fläche in heller und dunkler Darstellung.',
    'theme.token.color_text_description':
      'Fließtext in heller und dunkler Darstellung.',
    'theme.token.color_muted_text_description':
      'Zurückhaltender Text in heller und dunkler Darstellung.',
    'theme.token.color_border_description':
      'Rahmen in heller und dunkler Darstellung.',
    'theme.token.color_primary_description':
      'Primärfarbe in heller und dunkler Darstellung.',
    'theme.token.color_primary_contrast_description':
      'Primärkontrast in heller und dunkler Darstellung.',
    'theme.token.color_accent_description':
      'Akzent in heller und dunkler Darstellung.',
    'theme.token.color_accent_contrast_description':
      'Akzentkontrast in heller und dunkler Darstellung.',
    'theme.token.color_focus_description':
      'Fokusindikator in heller und dunkler Darstellung.',
    'theme.token.color_success_description':
      'Erfolg in heller und dunkler Darstellung.',
    'theme.token.color_warning_description':
      'Warnung in heller und dunkler Darstellung.',
    'theme.token.color_danger_description':
      'Gefahr in heller und dunkler Darstellung.',
    'theme.token.typography_body_font_description':
      'Eine im Code der Website deklarierte Schrift.',
    'theme.token.typography_heading_font_description':
      'Eine im Code der Website deklarierte Schrift.',
    'theme.token.typography_base_size_description':
      'Die Grundschriftgröße im zulässigen Bereich.',
    'theme.token.typography_line_height_description':
      'Die Zeilenhöhe des Fließtexts im zulässigen Bereich.',
    'theme.token.typography_heading_weight_description':
      'Das Gewicht der Überschriften im zulässigen Bereich.',
    'theme.token.typography_scale_description':
      'Der Schriftmaßstab im zulässigen Bereich.',
    'theme.token.shape_border_width_description':
      'Die Rahmenstärke im zulässigen Bereich.',
    'theme.token.shape_radius_small_description':
      'Der kleine Radius im zulässigen Bereich.',
    'theme.token.shape_radius_medium_description':
      'Der mittlere Radius im zulässigen Bereich.',
    'theme.token.shape_radius_large_description':
      'Der große Radius im zulässigen Bereich.'
  }
});
