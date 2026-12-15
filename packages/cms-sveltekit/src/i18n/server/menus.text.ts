import { defineInterfaceText } from '../interface-text';

/**
 * Server messages for website menus, keyed by the code the server sends,
 * qualified with the `menus.` domain.
 */
export const menusServerText = defineInterfaceText({
  en: {
    'menus.database_not_configured': 'The database is not configured.',
    'menus.admin_required': 'Administrator access is required to change menus.',
    'menus.unknown_language': 'This language is not configured on this site.',
    'menus.unknown_area': 'This menu area is not declared by this site.',
    'menus.choose_area': 'Choose a menu area declared by this site.',
    'menus.choose_language': 'Choose a language configured on this site.',
    'menus.invalid_link':
      'Enter a label and a valid internal or external destination.',
    'menus.external_not_allowed':
      'External links are not allowed here: {label}.',
    'menus.menu_full': 'This menu allows at most {maximum} items: {label}.',
    'menus.not_found': 'This menu item was not found.',
    'menus.changed_elsewhere':
      'This menu changed elsewhere. Read it again before saving.',
    'menus.area_not_declared':
      'This menu item belongs to a menu area that this site no longer declares.',
    'menus.invalid_order': 'Send every menu item once, in the desired order.',
    'menus.menu_changed': 'This menu changed. Read it again before reordering.',
    'menus.item_changed':
      'A menu item changed. Read the menu again before reordering.',
    'menus.updated': 'This menu item was updated: {label}.',
    'menus.added': 'This menu item was added: {label}.',
    'menus.removed': 'This menu item was removed: {label}.',
    'menus.at_start':
      'This item is already at the start of this menu: {label}.',
    'menus.at_end': 'This item is already at the end of this menu: {label}.',
    'menus.moved_up': 'This item was moved up: {label}.',
    'menus.moved_down': 'This item was moved down: {label}.'
  },
  pl: {
    'menus.database_not_configured': 'Baza danych nie jest skonfigurowana.',
    'menus.admin_required':
      'Aby zmienić menu, potrzebny jest dostęp administratora.',
    'menus.unknown_language':
      'Ten język nie jest skonfigurowany w tej witrynie.',
    'menus.unknown_area': 'Tego obszaru menu witryna nie deklaruje.',
    'menus.choose_area': 'Wybierz obszar menu zadeklarowany przez tę witrynę.',
    'menus.choose_language': 'Wybierz język skonfigurowany w tej witrynie.',
    'menus.invalid_link':
      'Podaj etykietę oraz prawidłowy adres wewnętrzny lub zewnętrzny.',
    'menus.external_not_allowed':
      'Linki zewnętrzne nie są tu dozwolone: {label}.',
    'menus.menu_full': 'Maksymalna liczba elementów: {maximum}. Menu: {label}.',
    'menus.not_found': 'Nie znaleziono tego elementu menu.',
    'menus.changed_elsewhere':
      'To menu zmieniono w innym miejscu. Wczytaj je ponownie przed zapisaniem.',
    'menus.area_not_declared':
      'Ten element menu należy do obszaru menu, którego witryna już nie deklaruje.',
    'menus.invalid_order':
      'Wyślij każdy element menu raz, w pożądanej kolejności.',
    'menus.menu_changed':
      'To menu zmieniono. Wczytaj je ponownie przed zmianą kolejności.',
    'menus.item_changed':
      'Element menu zmieniono. Wczytaj ponownie menu przed zmianą kolejności.',
    'menus.updated': 'Zaktualizowano ten element menu: {label}.',
    'menus.added': 'Dodano ten element menu: {label}.',
    'menus.removed': 'Usunięto ten element menu: {label}.',
    'menus.at_start': 'Ten element jest już na początku tego menu: {label}.',
    'menus.at_end': 'Ten element jest już na końcu tego menu: {label}.',
    'menus.moved_up': 'Ten element przesunięto w górę: {label}.',
    'menus.moved_down': 'Ten element przesunięto w dół: {label}.'
  },
  de: {
    'menus.database_not_configured': 'Die Datenbank ist nicht konfiguriert.',
    'menus.admin_required':
      'Zum Ändern von Menüs ist Administratorzugriff erforderlich.',
    'menus.unknown_language':
      'Diese Sprache ist auf dieser Website nicht konfiguriert.',
    'menus.unknown_area':
      'Dieser Menübereich ist von dieser Website nicht deklariert.',
    'menus.choose_area':
      'Wählen Sie einen von dieser Website deklarierten Menübereich.',
    'menus.choose_language':
      'Wählen Sie eine auf dieser Website konfigurierte Sprache.',
    'menus.invalid_link':
      'Geben Sie eine Bezeichnung und ein gültiges internes oder externes Ziel an.',
    'menus.external_not_allowed':
      'Externe Links sind hier nicht zulässig: {label}.',
    'menus.menu_full':
      'Maximale Anzahl der Einträge: {maximum}. Menü: {label}.',
    'menus.not_found': 'Dieser Menüeintrag wurde nicht gefunden.',
    'menus.changed_elsewhere':
      'Dieses Menü wurde an anderer Stelle geändert. Laden Sie es vor dem Speichern erneut.',
    'menus.area_not_declared':
      'Dieser Menüeintrag gehört zu einem Menübereich, den diese Website nicht mehr deklariert.',
    'menus.invalid_order':
      'Senden Sie jeden Menüeintrag einmal in der gewünschten Reihenfolge.',
    'menus.menu_changed':
      'Dieses Menü wurde geändert. Laden Sie es vor der Neuanordnung erneut.',
    'menus.item_changed':
      'Ein Menüeintrag wurde geändert. Laden Sie das Menü vor der Neuanordnung erneut.',
    'menus.updated': 'Dieser Menüeintrag wurde aktualisiert: {label}.',
    'menus.added': 'Dieser Menüeintrag wurde hinzugefügt: {label}.',
    'menus.removed': 'Dieser Menüeintrag wurde entfernt: {label}.',
    'menus.at_start':
      'Dieser Eintrag steht bereits am Anfang dieses Menüs: {label}.',
    'menus.at_end':
      'Dieser Eintrag steht bereits am Ende dieses Menüs: {label}.',
    'menus.moved_up': 'Dieser Eintrag wurde nach oben verschoben: {label}.',
    'menus.moved_down': 'Dieser Eintrag wurde nach unten verschoben: {label}.'
  }
});
