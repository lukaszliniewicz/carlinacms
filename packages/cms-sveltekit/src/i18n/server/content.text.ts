import { defineInterfaceText } from '../interface-text';

/**
 * Server messages for structured page content, keyed by the validation
 * issue code the server sends, qualified with the `content.` domain.
 * Producers stamp the values the wording needs (a field's site label, a
 * bound) as `params` beside the English message; display falls back to
 * that sentence whenever a value is missing.
 */
export const contentServerText = defineInterfaceText({
  en: {
    'content.field_too_short': 'Use at least {minimum} characters: {label}.',
    'content.field_too_long': 'Use at most {maximum} characters: {label}.',
    'content.unknown_field':
      'This section can contain only the fields the site declares.',
    'content.invalid_field_namespace': 'This field needs a nested value.',
    'content.code_owned_value_persisted':
      'This value is managed by the site and cannot be stored here: {label}.',
    'content.required_field_missing': 'This field is required: {label}.',
    'content.invalid_field_type': 'This field must contain text: {label}.',
    'content.invalid_link': 'This link is not valid: {label}.',
    'content.invalid_link_scheme':
      'This link uses a destination that is not allowed: {label}.',
    'content.link_label_missing': 'This link needs visible text: {label}.',
    'content.invalid_media':
      'This field must use an item from the media library: {label}.',
    'content.invalid_reference':
      'This field must reference a declared page or record: {label}.',
    'content.media_alt_missing':
      'Add an image description or mark the item as decorative: {label}.',
    'content.invalid_media_focal_point':
      'The focal point must be between 0 and 100.',
    'content.invalid_number':
      'This number is outside the allowed range: {label}.',
    'content.invalid_boolean': 'This field must be on or off: {label}.',
    'content.invalid_enum_value':
      'Choose one of the options declared for this field: {label}.',
    'content.invalid_collection':
      'This field must contain a list of items: {label}.',
    'content.collection_too_small': 'Add at least {minimum} items: {label}.',
    'content.collection_too_large': 'Use at most {maximum} items: {label}.',
    'content.invalid_collection_item_id':
      'This item needs a lasting identifier: {label}.',
    'content.duplicate_collection_item_id':
      'This identifier is used more than once.',
    'content.field_not_editable': 'This field cannot be changed here: {label}.',
    'content.visibility_not_editable':
      'The visibility of this field cannot be changed here: {label}.',
    'content.collection_count_not_editable':
      'The number of items in this field cannot be changed here: {label}.',
    'content.collection_order_not_editable':
      'The order of items in this field cannot be changed here: {label}.',
    'content.shared_field_diverged':
      'This field must match the original page: {label}.',
    'content.translation_collection_misaligned':
      'The items must keep the same identifiers and order as the original page: {label}.',
    'content.invalid_structured_content':
      'This section content is not in the expected form.',
    'content.unknown_surface':
      'This section is not declared by the site: {label}.',
    'content.surface_not_applicable':
      'This section is not declared for this page: {label}.',
    'content.invalid_surface_payload':
      'This section is not in the expected form: {label}.',
    'content.invalid_surface_visibility':
      'Visibility can be stored only for a field that allows it.',
    'content.required_surface_missing':
      'This section is required before publication: {label}.',
    'content.block_not_allowed': 'This block is not allowed on this page.',
    'content.data_block_nested':
      'A data block must sit at the top level of the page.',
    'content.data_block_not_supported':
      'Data blocks can be placed only in the page body: {label}.',
    'content.data_block_unknown': 'This block is not registered on this site.',
    'content.data_block_schema_mismatch':
      'This block must use version {expected}: {label}.',
    'content.data_block_invalid_json':
      'The values stored in this block cannot be read: {label}.',
    'content.invalid_data_block_values':
      'This block needs a set of field values: {label}.'
  },
  pl: {
    'content.field_too_short':
      'Minimalna liczba znaków: {minimum}. Pole: {label}.',
    'content.field_too_long':
      'Maksymalna liczba znaków: {maximum}. Pole: {label}.',
    'content.unknown_field':
      'Ta sekcja może zawierać tylko pola zadeklarowane przez witrynę.',
    'content.invalid_field_namespace': 'To pole wymaga wartości zagnieżdżonej.',
    'content.code_owned_value_persisted':
      'Tą wartością zarządza witryna i nie można jej tu zapisać: {label}.',
    'content.required_field_missing': 'To pole jest wymagane: {label}.',
    'content.invalid_field_type': 'To pole musi zawierać tekst: {label}.',
    'content.invalid_link': 'Ten link jest nieprawidłowy: {label}.',
    'content.invalid_link_scheme':
      'Ten link używa niedozwolonego celu: {label}.',
    'content.link_label_missing':
      'Ten link potrzebuje widocznego tekstu: {label}.',
    'content.invalid_media':
      'To pole musi używać elementu z biblioteki mediów: {label}.',
    'content.invalid_reference':
      'To pole musi wskazywać zadeklarowaną stronę lub wpis: {label}.',
    'content.media_alt_missing':
      'Dodaj opis obrazu lub oznacz element jako dekoracyjny: {label}.',
    'content.invalid_media_focal_point':
      'Punkt ogniskowy musi być w zakresie od 0 do 100.',
    'content.invalid_number':
      'Ta liczba wykracza poza dozwolony zakres: {label}.',
    'content.invalid_boolean':
      'To pole musi być włączone lub wyłączone: {label}.',
    'content.invalid_enum_value':
      'Wybierz jedną z opcji zadeklarowanych dla tego pola: {label}.',
    'content.invalid_collection':
      'To pole musi zawierać listę elementów: {label}.',
    'content.collection_too_small':
      'Minimalna liczba elementów: {minimum}. Pole: {label}.',
    'content.collection_too_large':
      'Maksymalna liczba elementów: {maximum}. Pole: {label}.',
    'content.invalid_collection_item_id':
      'Ten element potrzebuje trwałego identyfikatora: {label}.',
    'content.duplicate_collection_item_id':
      'Ten identyfikator jest użyty więcej niż raz.',
    'content.field_not_editable': 'Tego pola nie można tu zmienić: {label}.',
    'content.visibility_not_editable':
      'Widoczności tego pola nie można tu zmienić: {label}.',
    'content.collection_count_not_editable':
      'Liczby elementów w tym polu nie można tu zmienić: {label}.',
    'content.collection_order_not_editable':
      'Kolejności elementów w tym polu nie można tu zmienić: {label}.',
    'content.shared_field_diverged':
      'To pole musi odpowiadać oryginałowi: {label}.',
    'content.translation_collection_misaligned':
      'Elementy muszą zachować te same identyfikatory i kolejność co w oryginale: {label}.',
    'content.invalid_structured_content':
      'Treść tej sekcji nie ma oczekiwanej formy.',
    'content.unknown_surface':
      'Ta sekcja nie jest zadeklarowana przez witrynę: {label}.',
    'content.surface_not_applicable':
      'Ta sekcja nie jest zadeklarowana dla tej strony: {label}.',
    'content.invalid_surface_payload':
      'Ta sekcja nie ma oczekiwanej formy: {label}.',
    'content.invalid_surface_visibility':
      'Widoczność można zapisać tylko dla pola, które na to pozwala.',
    'content.required_surface_missing':
      'Ta sekcja jest wymagana przed publikacją: {label}.',
    'content.block_not_allowed': 'Ten blok nie jest dozwolony na tej stronie.',
    'content.data_block_nested':
      'Blok danych musi znajdować się na najwyższym poziomie strony.',
    'content.data_block_not_supported':
      'Bloki danych można umieszczać tylko w treści strony: {label}.',
    'content.data_block_unknown':
      'Ten blok nie jest zarejestrowany w tej witrynie.',
    'content.data_block_schema_mismatch':
      'Ten blok musi używać wersji {expected}: {label}.',
    'content.data_block_invalid_json':
      'Nie można odczytać wartości zapisanych w tym bloku: {label}.',
    'content.invalid_data_block_values':
      'Ten blok wymaga zestawu wartości pól: {label}.'
  },
  de: {
    'content.field_too_short':
      'Geben Sie mindestens {minimum} Zeichen ein: {label}.',
    'content.field_too_long':
      'Geben Sie höchstens {maximum} Zeichen ein: {label}.',
    'content.unknown_field':
      'Dieser Abschnitt darf nur die von der Website deklarierten Felder enthalten.',
    'content.invalid_field_namespace':
      'Dieses Feld benötigt einen verschachtelten Wert.',
    'content.code_owned_value_persisted':
      'Dieser Wert wird von der Website verwaltet und kann hier nicht gespeichert werden: {label}.',
    'content.required_field_missing': 'Dieses Feld ist erforderlich: {label}.',
    'content.invalid_field_type': 'Dieses Feld muss Text enthalten: {label}.',
    'content.invalid_link': 'Dieser Link ist ungültig: {label}.',
    'content.invalid_link_scheme':
      'Dieser Link verwendet ein nicht erlaubtes Ziel: {label}.',
    'content.link_label_missing':
      'Dieser Link benötigt sichtbaren Text: {label}.',
    'content.invalid_media':
      'Dieses Feld muss einen Eintrag aus der Mediathek verwenden: {label}.',
    'content.invalid_reference':
      'Dieses Feld muss auf eine deklarierte Seite oder einen Eintrag verweisen: {label}.',
    'content.media_alt_missing':
      'Fügen Sie eine Bildbeschreibung hinzu oder markieren Sie den Eintrag als dekorativ: {label}.',
    'content.invalid_media_focal_point':
      'Der Brennpunkt muss zwischen 0 und 100 liegen.',
    'content.invalid_number':
      'Diese Zahl liegt außerhalb des zulässigen Bereichs: {label}.',
    'content.invalid_boolean':
      'Dieses Feld muss ein- oder ausgeschaltet sein: {label}.',
    'content.invalid_enum_value':
      'Wählen Sie eine der für dieses Feld deklarierten Optionen: {label}.',
    'content.invalid_collection':
      'Dieses Feld muss eine Liste von Einträgen enthalten: {label}.',
    'content.collection_too_small':
      'Erforderliche Anzahl der Einträge: {minimum}. Feld: {label}.',
    'content.collection_too_large':
      'Zulässige Anzahl der Einträge: {maximum}. Feld: {label}.',
    'content.invalid_collection_item_id':
      'Dieser Eintrag benötigt eine dauerhafte Kennung: {label}.',
    'content.duplicate_collection_item_id':
      'Diese Kennung wird mehrfach verwendet.',
    'content.field_not_editable':
      'Dieses Feld kann hier nicht geändert werden: {label}.',
    'content.visibility_not_editable':
      'Die Sichtbarkeit dieses Felds kann hier nicht geändert werden: {label}.',
    'content.collection_count_not_editable':
      'Die Anzahl der Einträge in diesem Feld kann hier nicht geändert werden: {label}.',
    'content.collection_order_not_editable':
      'Die Reihenfolge der Einträge in diesem Feld kann hier nicht geändert werden: {label}.',
    'content.shared_field_diverged':
      'Dieses Feld muss mit dem Original übereinstimmen: {label}.',
    'content.translation_collection_misaligned':
      'Die Einträge müssen dieselben Kennungen und dieselbe Reihenfolge wie im Original beibehalten: {label}.',
    'content.invalid_structured_content':
      'Der Inhalt dieses Abschnitts hat nicht die erwartete Form.',
    'content.unknown_surface':
      'Dieser Abschnitt ist von der Website nicht deklariert: {label}.',
    'content.surface_not_applicable':
      'Dieser Abschnitt ist für diese Seite nicht deklariert: {label}.',
    'content.invalid_surface_payload':
      'Dieser Abschnitt hat nicht die erwartete Form: {label}.',
    'content.invalid_surface_visibility':
      'Die Sichtbarkeit kann nur für ein Feld gespeichert werden, das dies erlaubt.',
    'content.required_surface_missing':
      'Dieser Abschnitt ist vor der Veröffentlichung erforderlich: {label}.',
    'content.block_not_allowed':
      'Dieser Block ist auf dieser Seite nicht erlaubt.',
    'content.data_block_nested':
      'Ein Datenblock muss auf der obersten Ebene der Seite stehen.',
    'content.data_block_not_supported':
      'Datenblöcke können nur im Seiteninhalt stehen: {label}.',
    'content.data_block_unknown':
      'Dieser Block ist auf dieser Website nicht registriert.',
    'content.data_block_schema_mismatch':
      'Dieser Block muss Version {expected} verwenden: {label}.',
    'content.data_block_invalid_json':
      'Die in diesem Block gespeicherten Werte können nicht gelesen werden: {label}.',
    'content.invalid_data_block_values':
      'Dieser Block benötigt eine Reihe von Feldwerten: {label}.'
  }
});
