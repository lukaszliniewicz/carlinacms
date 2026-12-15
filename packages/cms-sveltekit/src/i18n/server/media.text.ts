import { defineInterfaceText } from '../interface-text';

/**
 * Server messages for the media library, keyed by the code the server
 * sends, qualified with the `media.` domain.
 */
export const mediaServerText = defineInterfaceText({
  en: {
    'media.database_not_configured': 'The database is not configured.',
    'media.admin_required': 'Administrator access is required to delete media.',
    'media.not_found': 'This file was not found in the media library.',
    'media.changed_elsewhere':
      'This file changed elsewhere. Read it again before deleting.',
    'media.in_use':
      'This file is still in use. Remove all references to it first.',
    'media.cleanup_incomplete':
      'The file was removed from the media library, but some stored files remain. An administrator must retry the cleanup.',
    'media.choose_file': 'Choose a file to upload.',
    'media.already_exists': 'This file already exists in the media library.',
    'media.upload_accepted':
      'Upload accepted. The resized versions are being prepared.',
    'media.deleted': 'This file was deleted: {label}.'
  },
  pl: {
    'media.database_not_configured': 'Baza danych nie jest skonfigurowana.',
    'media.admin_required':
      'Aby usunąć media, potrzebny jest dostęp administratora.',
    'media.not_found': 'Nie znaleziono tego pliku w bibliotece mediów.',
    'media.changed_elsewhere':
      'Ten plik zmieniono w innym miejscu. Wczytaj go ponownie przed usunięciem.',
    'media.in_use':
      'Ten plik jest nadal używany. Usuń najpierw wszystkie odwołania do niego.',
    'media.cleanup_incomplete':
      'Plik usunięto z biblioteki mediów, ale część zapisanych plików pozostała. Administrator musi ponowić czyszczenie.',
    'media.choose_file': 'Wybierz plik do przesłania.',
    'media.already_exists': 'Ten plik już istnieje w bibliotece mediów.',
    'media.upload_accepted':
      'Przyjęto przesłany plik. Trwa przygotowywanie wersji w innych rozmiarach.',
    'media.deleted': 'Usunięto ten plik: {label}.'
  },
  de: {
    'media.database_not_configured': 'Die Datenbank ist nicht konfiguriert.',
    'media.admin_required':
      'Zum Löschen von Medien ist Administratorzugriff erforderlich.',
    'media.not_found': 'Diese Datei wurde in der Mediathek nicht gefunden.',
    'media.changed_elsewhere':
      'Diese Datei wurde an anderer Stelle geändert. Laden Sie sie vor dem Löschen erneut.',
    'media.in_use':
      'Diese Datei wird noch verwendet. Entfernen Sie zuerst alle Verweise darauf.',
    'media.cleanup_incomplete':
      'Der Eintrag wurde aus der Mediathek gelöscht, aber einige gespeicherte Dateien sind geblieben. Ein Administrator muss die Bereinigung erneut ausführen.',
    'media.choose_file': 'Wählen Sie eine Datei zum Hochladen.',
    'media.already_exists': 'Diese Datei existiert bereits in der Mediathek.',
    'media.upload_accepted':
      'Der Upload wurde angenommen. Die skalierten Versionen werden vorbereitet.',
    'media.deleted': 'Diese Datei wurde gelöscht: {label}.'
  }
});
