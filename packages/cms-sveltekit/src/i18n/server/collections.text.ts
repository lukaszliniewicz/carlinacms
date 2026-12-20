import { defineInterfaceText } from '../interface-text';

/**
 * Server messages for collections and the localized record store they share
 * with modules, keyed by the code the producer sends (`collection.` and
 * `record.`). Producers keep answering in English for agents and logs, where
 * a slug is still a slug; these entries are what an editor reads, so they
 * speak of an item and its address.
 */
export const collectionsServerText = defineInterfaceText({
  en: {
    'collection.not_found': 'This collection does not exist.',
    'collection.not_localized':
      'This collection is in one language only, so its items have no translations.',
    'collection.not_manual':
      'Only a collection in manual order can be reordered.',
    'collection.values_invalid': 'Review the highlighted fields.',
    'collection.title_invalid':
      'Give it a title of at most {maximum} characters.',
    'collection.media_invalid':
      'A media field points to a missing or unsuitable file. Choose it again from the media library.',
    'collection.slug_unsupported':
      'Items in this collection have no page of their own, so they take no address.',
    'collection.slug_invalid':
      'Use lower-case letters, digits and single hyphens in the address.',
    'collection.slug_required': 'Give it an address before publishing it.',
    'collection.tags_invalid': 'Use at most 20 short tags.',
    'collection.tags_unsupported': 'This collection does not use tags.',
    'record.changed_elsewhere':
      'This item changed elsewhere. Reload it and try again.',
    'record.source_changed':
      'The original changed or was removed. Reload this translation.',
    'record.group_changed':
      'Something changed while the translations were being saved. Reload and try again.',
    'record.list_changed': 'The list changed. Reload it before reordering.',
    'record.slug_taken':
      'Another item in this language already uses this address. Choose another one.',
    'record.translation_exists': 'That translation already exists.',
    'record.has_translations':
      'Remove its translations before removing the original.',
    'record.not_published': 'This item is not published.',
    'record.list_full':
      'This list already holds as many items in this language as it can.',
    'record.not_found': 'Item not found.',
    'record.unknown_locale': 'This language is not set up for the site.',
    'record.primary_locale_only':
      'Create new items in the primary language, then add translations.',
    'record.target_locale': 'Choose a target language the site has set up.',
    'record.source_not_found': 'The original item was not found.',
    'record.translate_from_primary':
      'Create translations from the original item in the primary language.',
    'record.publish_requires_publisher':
      'Publisher access is required to publish this item.',
    'record.remove_requires_admin':
      'Administrator access is required to remove this item.',
    'record.lock_version_missing': 'Reload this item and try again.',
    'record.reorder_invalid':
      'The list could not be reordered. Reload it and try again.'
  },
  pl: {
    'collection.not_found': 'Ta kolekcja nie istnieje.',
    'collection.not_localized':
      'Ta kolekcja ma tylko jeden język, więc jej elementy nie mają tłumaczeń.',
    'collection.not_manual':
      'Kolejność można zmieniać tylko w kolekcji z ręcznym porządkiem.',
    'collection.values_invalid': 'Sprawdź zaznaczone pola.',
    'collection.title_invalid':
      'Nadaj tytuł o długości najwyżej {maximum} znaków.',
    'collection.media_invalid':
      'Pole multimediów wskazuje na brakujący lub nieodpowiedni plik. Wybierz go ponownie z biblioteki multimediów.',
    'collection.slug_unsupported':
      'Elementy tej kolekcji nie mają własnych stron, więc nie mają adresu.',
    'collection.slug_invalid':
      'W adresie używaj małych liter, cyfr i pojedynczych łączników.',
    'collection.slug_required': 'Przed publikacją nadaj adres.',
    'collection.tags_invalid': 'Użyj najwyżej 20 krótkich tagów.',
    'collection.tags_unsupported': 'Ta kolekcja nie używa tagów.',
    'record.changed_elsewhere':
      'Ten element zmienił się w innym miejscu. Wczytaj go ponownie i spróbuj jeszcze raz.',
    'record.source_changed':
      'Oryginał zmienił się lub został usunięty. Wczytaj to tłumaczenie ponownie.',
    'record.group_changed':
      'Podczas zapisywania tłumaczeń coś się zmieniło. Wczytaj ponownie i spróbuj jeszcze raz.',
    'record.list_changed':
      'Lista się zmieniła. Wczytaj ją ponownie przed zmianą kolejności.',
    'record.slug_taken':
      'Inny element w tym języku używa już tego adresu. Wybierz inny.',
    'record.translation_exists': 'To tłumaczenie już istnieje.',
    'record.has_translations':
      'Przed usunięciem oryginału usuń jego tłumaczenia.',
    'record.not_published': 'Ten element nie jest opublikowany.',
    'record.list_full':
      'Ta lista ma już w tym języku tyle elementów, ile może pomieścić.',
    'record.not_found': 'Nie znaleziono elementu.',
    'record.unknown_locale': 'Ten język nie jest skonfigurowany w witrynie.',
    'record.primary_locale_only':
      'Nowe elementy twórz w języku głównym, a potem dodawaj tłumaczenia.',
    'record.target_locale': 'Wybierz język docelowy skonfigurowany w witrynie.',
    'record.source_not_found': 'Nie znaleziono oryginalnego elementu.',
    'record.translate_from_primary':
      'Tłumaczenia twórz z oryginalnego elementu w języku głównym.',
    'record.publish_requires_publisher':
      'Do opublikowania tego elementu potrzebne są uprawnienia do publikowania.',
    'record.remove_requires_admin':
      'Do usunięcia tego elementu potrzebne są uprawnienia administratora.',
    'record.lock_version_missing':
      'Wczytaj ten element ponownie i spróbuj jeszcze raz.',
    'record.reorder_invalid':
      'Nie udało się zmienić kolejności listy. Wczytaj ją ponownie i spróbuj jeszcze raz.'
  },
  de: {
    'collection.not_found': 'Diese Sammlung gibt es nicht.',
    'collection.not_localized':
      'Diese Sammlung hat nur eine Sprache, daher haben ihre Einträge keine Übersetzungen.',
    'collection.not_manual':
      'Nur eine Sammlung mit manueller Reihenfolge lässt sich umsortieren.',
    'collection.values_invalid': 'Prüfen Sie die markierten Felder.',
    'collection.title_invalid':
      'Geben Sie einen Titel mit höchstens {maximum} Zeichen ein.',
    'collection.media_invalid':
      'Ein Medienfeld verweist auf eine fehlende oder ungeeignete Datei. Wählen Sie sie erneut aus der Mediathek.',
    'collection.slug_unsupported':
      'Einträge dieser Sammlung haben keine eigene Seite und daher keine Adresse.',
    'collection.slug_invalid':
      'Verwenden Sie in der Adresse Kleinbuchstaben, Ziffern und einzelne Bindestriche.',
    'collection.slug_required':
      'Geben Sie vor dem Veröffentlichen eine Adresse an.',
    'collection.tags_invalid': 'Verwenden Sie höchstens 20 kurze Schlagwörter.',
    'collection.tags_unsupported':
      'Diese Sammlung verwendet keine Schlagwörter.',
    'record.changed_elsewhere':
      'Dieser Eintrag wurde an anderer Stelle geändert. Laden Sie ihn neu und versuchen Sie es noch einmal.',
    'record.source_changed':
      'Das Original wurde geändert oder entfernt. Laden Sie diese Übersetzung neu.',
    'record.group_changed':
      'Beim Speichern der Übersetzungen hat sich etwas geändert. Laden Sie neu und versuchen Sie es noch einmal.',
    'record.list_changed':
      'Die Liste hat sich geändert. Laden Sie sie vor dem Umsortieren neu.',
    'record.slug_taken':
      'Ein anderer Eintrag in dieser Sprache verwendet diese Adresse bereits. Wählen Sie eine andere.',
    'record.translation_exists': 'Diese Übersetzung gibt es bereits.',
    'record.has_translations':
      'Entfernen Sie zuerst die Übersetzungen, dann das Original.',
    'record.not_published': 'Dieser Eintrag ist nicht veröffentlicht.',
    'record.list_full':
      'Diese Liste enthält in dieser Sprache bereits so viele Einträge, wie sie aufnehmen kann.',
    'record.not_found': 'Eintrag nicht gefunden.',
    'record.unknown_locale':
      'Diese Sprache ist für die Website nicht eingerichtet.',
    'record.primary_locale_only':
      'Legen Sie neue Einträge in der Hauptsprache an und fügen Sie dann Übersetzungen hinzu.',
    'record.target_locale':
      'Wählen Sie eine Zielsprache, die für die Website eingerichtet ist.',
    'record.source_not_found': 'Der Originaleintrag wurde nicht gefunden.',
    'record.translate_from_primary':
      'Erstellen Sie Übersetzungen aus dem Originaleintrag in der Hauptsprache.',
    'record.publish_requires_publisher':
      'Zum Veröffentlichen dieses Eintrags brauchen Sie Veröffentlichungsrechte.',
    'record.remove_requires_admin':
      'Zum Entfernen dieses Eintrags brauchen Sie Administratorrechte.',
    'record.lock_version_missing':
      'Laden Sie diesen Eintrag neu und versuchen Sie es noch einmal.',
    'record.reorder_invalid':
      'Die Reihenfolge der Liste ließ sich nicht ändern. Laden Sie sie neu und versuchen Sie es noch einmal.'
  }
});
