import { defineInterfaceText } from '../interface-text';

/**
 * Server messages for pages, keyed by the stable code the producer
 * sends, qualified with the `page.` domain. Producers keep answering in
 * English for agents and logs; these entries are the plainer wording an
 * editor sees, with values the response supplies as `params`. The
 * `page.field.<key>` entries are the engine-default labels for page
 * draft fields, matched against the label the producer stamps so a
 * site's own wording is never replaced.
 */
export const pageServerText = defineInterfaceText({
  en: {
    'page.database_not_configured': 'The database is not configured.',
    'page.publish_not_allowed':
      'Publishing requires publisher or administrator access.',
    'page.review_fields': 'Review the highlighted fields.',
    'page.review_fields_both_pages':
      'Review the highlighted fields on both pages.',
    'page.not_found': 'Page not found.',
    'page.pair_not_found': 'This pair of pages was not found.',
    'page.changed_elsewhere':
      'This page changed elsewhere. Reload it and try again.',
    'page.source_changed_elsewhere':
      'The original page changed or was removed. Reload it before saving.',
    'page.source_changed':
      'The original page changed. Read it again before continuing.',
    'page.pair_changed_elsewhere':
      'One side of this pair of pages changed elsewhere. Reload both sides before saving.',
    'page.pair_relationship_changed':
      'The relationship between these pages changed. Reload before saving.',
    'page.pair_required': 'Both pages of the pair are required.',
    'page.hero_image_invalid':
      'Choose an image from the media library for the hero image.',
    'page.social_image_invalid':
      'Choose an image from the media library for sharing.',
    'page.hero_and_social_image_invalid':
      'The hero and sharing images must be images from the media library.',
    'page.body_media_invalid':
      'A media item used in the body is missing or has the wrong type.',
    'page.structured_media_invalid':
      'A media item used in a section is missing or has the wrong type.',
    'page.structured_content_invalid':
      'This page content is not in the expected form.',
    'page.blocks_invalid':
      'Page blocks are not allowed here or do not match their data block fields.',
    'page.kind_not_creatable':
      'Choose a kind of page this site offers for new pages.',
    'page.slug_collection_route':
      'A collection publishes its items under {path}, so a page there would clash with it. Choose another address.',
    'page.slug_redirected':
      'A redirect already leaves from {path}, so a page there could not be reached. Remove the redirect first or choose another address.',
    'page.change_slug_not_allowed':
      'Publisher access is required to change a page address.',
    'page.home_slug_fixed': 'The home page address cannot change.',
    'page.change_slug_kind_unsupported':
      'This kind of content changes its address from its own screen.',
    'page.slug_unchanged': 'The page already uses this address.',
    'page.schedule_not_allowed':
      'Publisher access is required to schedule publication.',
    'page.schedule_time_invalid':
      'Choose a publication time at least one minute and at most two years ahead. Scheduling in the editor needs JavaScript to read your time zone.',
    'page.schedule_kind_unsupported':
      'This kind of content is scheduled from its own screen.',
    'page.not_scheduled': 'This page has no scheduled publication.',
    'page.schedule_changed_elsewhere':
      'The scheduled publication changed elsewhere. Read the page again before scheduling or cancelling.',
    'page.draft_saved': 'Draft saved.',
    'page.published': 'Page published.',
    'page.draft_saved_markup_removed':
      'Draft saved, but some of its markup was removed.',
    'page.published_markup_removed':
      'Page published, but some of its markup was removed.',
    'page.pair_saved_markup_removed':
      'Both pages saved, but some of their markup was removed.',
    'page.markup_removed':
      'The block “{block}” loses markup that no block of this site declares: {markup}.',
    'page.block_taken_apart':
      'The block “{block}” does not stay whole, because no block of this site declares its markup: {markup}.',
    'page.markup_removal_unacknowledged':
      'Nothing was saved, because saving would take apart blocks that are on the page now.',
    'page.version_restored_without_markup':
      'The draft is back to that version, except for markup a draft may not hold, removed from: {blocks}.',
    'page.pair_drafts_saved': 'Both drafts saved.',
    'page.pair_published': 'Both pages published.',
    'page.pair_saved_selected_published':
      'Page pair saved and selected page published.',
    'page.scheduled': 'The saved draft is scheduled for publication.',
    'page.schedule_cancelled': 'The scheduled publication was cancelled.',
    'page.lock_version_required': 'Reload the page and try again.',
    'page.publish_blocked':
      'Publishing is blocked until the listed issues are resolved.',
    'page.publish_source_first':
      'The draft of the original page changed in this workspace. Publish the original first, or publish both pages together.',
    'page.source_section_changed':
      'The sections of the original page changed without a matching edit to this translation.',
    'page.pair_drafts_required': 'Both page drafts are required.',
    'page.page_draft_required': 'A page draft is required to save.',
    'page.language_not_found': 'Language not found.',
    'page.unpublish_not_allowed':
      'Unpublishing requires publisher or administrator access.',
    'page.delete_not_allowed':
      'Deleting a page draft requires administrator access.',
    'page.restore_not_allowed':
      'Restoring a version requires administrator access.',
    'page.delete_requires_unpublish':
      'Unpublish this page before deleting its draft.',
    'page.delete_requires_no_translations':
      'Remove the translations of this page before deleting the original.',
    'page.delete_restricted':
      'Only pages created in the editor can be deleted permanently. Pages that the site provides can be unpublished instead.',
    'page.revision_not_found': 'This version was not found.',
    'page.not_published':
      'This page has never been published, so there is no published version to go back to.',
    'page.revision_restored':
      'This version is now the draft. The published page was not changed.',
    'page.draft_matches_published': 'The draft now matches the published page.',
    'page.restore_failed': 'This version could not be restored as a draft.',
    'page.revert_failed':
      'The draft could not be reverted to the published page.',
    'page.version_restored_as_draft':
      'Version {version} is now the draft. The published page did not change.',
    'page.unpublished_draft_retained':
      'This page is now a draft. Its public version was removed and the draft was retained. The menu was not changed.',
    'page.unpublish_context_missing':
      'The page could not be identified for unpublishing.',
    'page.page_mismatch':
      'The submitted page does not match the page being edited.',
    'page.current_version_required': 'A current version is required.',
    'page.translation_review_complete':
      'All translated fields and blocks are reviewed.',
    'page.translation_review_optional':
      'Review is optional. The translation can be published now.',
    'page.translation_review_recommended':
      'Review is recommended. Confirm ‘publish anyway’ to continue.',
    'page.translation_review_acknowledged':
      'The review warnings were acknowledged for this publication.',
    'page.translation_review_required':
      'Review is required. Mark every translated field and block as reviewed before publishing.',
    'page.primary_language_required':
      'New pages must be in the primary language of this site.',
    'page.create_fields_required':
      'A page heading, an introduction and a page address are required.',
    'page.content_invalid': 'This page content is not valid or is too long.',
    'page.slug_taken': 'That page address is already in use.',
    'page.slug_invalid':
      'The page address must use lower-case letters, numbers and hyphens only.',
    'page.target_language_required':
      'Choose a configured language for the translation.',
    'page.source_not_found': 'The original page was not found.',
    'page.translation_requires_original':
      'A translation can be created only from the original page.',
    'page.translation_language_must_differ':
      'The translation language must differ from the language of the original page.',
    'page.translation_exists': 'This translation already exists.',
    'page.translation_created_concurrently':
      'This translation was just created. Reload to see it.',
    'page.publish_scope_required':
      'Publishing is not allowed with your current access.',
    'page.heading_required': 'A page heading is required.',
    'page.body_contains_heading':
      'The body must not contain the page heading. Use the page heading field.',
    'page.body_heading_level': 'Use heading levels two and three in the body.',
    'page.body_heading_order':
      'A subsection heading must follow a section heading.',
    'page.body_embed_not_allowed':
      'Active content such as scripts and embedded frames is not allowed in the body.',
    'page.hero_alt_missing':
      'The hero image needs an image description or must be marked as decorative.',
    'page.social_alt_missing': 'The sharing image needs an image description.',
    'page.body_image_alt_missing':
      'Every image in the body needs an image description, or an empty description when it is deliberately decorative.',
    'page.video_label_missing': 'Every video needs a label that describes it.',
    'page.video_captions_missing':
      'Every video needs a captions file on this site before publication.',
    'page.video_captions_details_missing':
      'The captions file of every video needs a language and a label.',
    'page.diagram_structure_invalid':
      'A diagram does not use the supported structure.',
    'page.diagram_invalid': 'This diagram could not be read: {detail}.',
    'page.link_malformed': 'This link is not valid: {href}.',
    'page.seo_title_warning':
      'Add a focused search-result title. The page heading will be used for now.',
    'page.meta_description_warning':
      'Add a description for search results. The introduction will be used for now.',
    'page.field_too_short': {
      one: 'Use at least {count} character: {label}.',
      other: 'Use at least {count} characters: {label}.'
    },
    'page.field_too_long': {
      one: 'Use at most {count} character: {label}.',
      other: 'Use at most {count} characters: {label}.'
    },
    'page.field_below_minimum':
      'This value is too small: {label}. Minimum: {minimum}.',
    'page.field_above_maximum':
      'This value is too large: {label}. Maximum: {maximum}.',
    'page.field_invalid': 'This value is not valid: {label}.',
    'page.field_invalid_value': 'Choose a valid value: {label}.',
    'page.field.h1': 'Page heading',
    'page.field.eyebrow': 'Eyebrow',
    'page.field.introduction': 'Introduction',
    'page.field.bodyHtml': 'Body',
    'page.field.structuredContent': 'Page sections',
    'page.field.heroVariant': 'Hero image layout',
    'page.field.heroAlt': 'Hero image description',
    'page.field.heroDecorative': 'Decorative hero image',
    'page.field.heroFocalX': 'Hero image focal point',
    'page.field.heroFocalY': 'Hero image focal point',
    'page.field.seoTitle': 'Search result title',
    'page.field.metaDescription': 'Search result description',
    'page.field.socialTitle': 'Sharing title',
    'page.field.socialDescription': 'Sharing description',
    'page.field.socialMediaId': 'Sharing image',
    'page.field.socialImageAlt': 'Sharing image description',
    'page.field.excludeFromSearch': 'Exclude from search results',
    'page.field.translationBlockState': 'Translation progress',
    'page.field.translationFieldState': 'Translation progress',
    'page.field.lockVersion': 'Version'
  },
  pl: {
    'page.database_not_configured': 'Baza danych nie jest skonfigurowana.',
    'page.publish_not_allowed':
      'Publikowanie wymaga dostępu redakcji naczelnej lub administratora.',
    'page.review_fields': 'Sprawdź oznaczone pola.',
    'page.review_fields_both_pages': 'Sprawdź oznaczone pola na obu stronach.',
    'page.not_found': 'Nie znaleziono strony.',
    'page.pair_not_found': 'Nie znaleziono tej pary stron.',
    'page.changed_elsewhere':
      'Tę stronę zmieniono w innym miejscu. Wczytaj ją ponownie i spróbuj jeszcze raz.',
    'page.source_changed_elsewhere':
      'Oryginał zmieniono lub usunięto. Wczytaj go ponownie przed zapisaniem.',
    'page.source_changed':
      'Oryginał został zmieniony. Odczytaj go ponownie przed kontynuacją.',
    'page.pair_changed_elsewhere':
      'Jedną stronę tej pary zmieniono w innym miejscu. Wczytaj obie strony ponownie przed zapisaniem.',
    'page.pair_relationship_changed':
      'Relacja między tymi stronami uległa zmianie. Wczytaj je ponownie przed zapisaniem.',
    'page.pair_required': 'Wymagane są obie strony pary.',
    'page.hero_image_invalid': 'Wybierz obraz główny z biblioteki mediów.',
    'page.social_image_invalid':
      'Wybierz obraz do udostępniania z biblioteki mediów.',
    'page.hero_and_social_image_invalid':
      'Obraz główny i obraz do udostępniania muszą pochodzić z biblioteki mediów.',
    'page.body_media_invalid':
      'Element multimediów użyty w treści strony nie istnieje lub ma niewłaściwy typ.',
    'page.structured_media_invalid':
      'Element multimediów użyty w sekcji nie istnieje lub ma niewłaściwy typ.',
    'page.structured_content_invalid':
      'Treść tej strony nie ma oczekiwanej formy.',
    'page.blocks_invalid':
      'Bloki strony nie są tu dozwolone lub nie pasują do pól swoich bloków danych.',
    'page.kind_not_creatable':
      'Wybierz rodzaj strony, który ta witryna oferuje dla nowych stron.',
    'page.slug_collection_route':
      'Pod adresem {path} kolekcja publikuje swoje wpisy, więc strona kolidowałaby z nią. Wybierz inny adres.',
    'page.slug_redirected':
      'Z adresu {path} prowadzi już przekierowanie, więc strona pod nim byłaby nieosiągalna. Najpierw usuń przekierowanie albo wybierz inny adres.',
    'page.change_slug_not_allowed':
      'Zmiana adresu strony wymaga uprawnień do publikowania.',
    'page.home_slug_fixed': 'Adresu strony głównej nie można zmienić.',
    'page.change_slug_kind_unsupported':
      'Adres tego rodzaju treści zmienia się na jej własnym ekranie.',
    'page.slug_unchanged': 'Strona już używa tego adresu.',
    'page.schedule_not_allowed':
      'Planowanie publikacji wymaga uprawnień do publikowania.',
    'page.schedule_time_invalid':
      'Wybierz termin co najmniej minutę i najwyżej dwa lata od teraz. Planowanie w edytorze wymaga JavaScriptu, aby odczytać Twoją strefę czasową.',
    'page.schedule_kind_unsupported':
      'Publikację tego rodzaju treści planuje się na jej własnym ekranie.',
    'page.not_scheduled': 'Ta strona nie ma zaplanowanej publikacji.',
    'page.schedule_changed_elsewhere':
      'Zaplanowana publikacja została zmieniona w innym miejscu. Wczytaj stronę ponownie, zanim zaplanujesz lub anulujesz publikację.',
    'page.draft_saved': 'Wersja robocza zapisana.',
    'page.published': 'Strona opublikowana.',
    'page.draft_saved_markup_removed':
      'Wersja robocza zapisana, ale część jej znaczników została usunięta.',
    'page.published_markup_removed':
      'Strona opublikowana, ale część jej znaczników została usunięta.',
    'page.pair_saved_markup_removed':
      'Obie strony zapisane, ale część ich znaczników została usunięta.',
    'page.markup_removed':
      'Blok „{block}” traci znaczniki, których nie deklaruje żaden blok tej witryny: {markup}.',
    'page.block_taken_apart':
      'Blok „{block}” nie pozostaje w całości, ponieważ żaden blok tej witryny nie deklaruje jego znaczników: {markup}.',
    'page.markup_removal_unacknowledged':
      'Nic nie zapisano, ponieważ zapis rozbiłby bloki, które są teraz na stronie.',
    'page.version_restored_without_markup':
      'Wersja robocza wróciła do tamtej wersji, z wyjątkiem niedozwolonych w niej znaczników, usuniętych z bloków: {blocks}.',
    'page.pair_drafts_saved': 'Obie wersje robocze zapisane.',
    'page.pair_published': 'Obie strony opublikowane.',
    'page.pair_saved_selected_published':
      'Para stron zapisana, a wybrana strona opublikowana.',
    'page.scheduled':
      'Zapisana wersja robocza została zaplanowana do publikacji.',
    'page.schedule_cancelled': 'Zaplanowana publikacja została anulowana.',
    'page.lock_version_required':
      'Wczytaj stronę ponownie i spróbuj jeszcze raz.',
    'page.publish_blocked':
      'Publikacja jest zablokowana do czasu rozwiązania wymienionych problemów.',
    'page.publish_source_first':
      'Wersja robocza oryginału zmieniła się w tym obszarze roboczym. Opublikuj najpierw oryginał albo opublikuj obie strony razem.',
    'page.source_section_changed':
      'Sekcje oryginału zmieniły się bez odpowiadającej temu tłumaczeniu edycji.',
    'page.pair_drafts_required': 'Wymagane są obie wersje robocze stron.',
    'page.page_draft_required':
      'Do zapisania wymagana jest wersja robocza strony.',
    'page.language_not_found': 'Nie znaleziono języka.',
    'page.unpublish_not_allowed':
      'Wycofanie z publikacji wymaga dostępu redakcji naczelnej lub administratora.',
    'page.delete_not_allowed':
      'Usunięcie wersji roboczej strony wymaga dostępu administratora.',
    'page.restore_not_allowed':
      'Przywrócenie wersji wymaga dostępu administratora.',
    'page.delete_requires_unpublish':
      'Wycofaj tę stronę z publikacji przed usunięciem jej wersji roboczej.',
    'page.delete_requires_no_translations':
      'Usuń tłumaczenia tej strony przed usunięciem oryginału.',
    'page.delete_restricted':
      'Trwale można usunąć tylko strony utworzone w edytorze. Strony dostarczane przez witrynę można zamiast tego wycofać z publikacji.',
    'page.revision_not_found': 'Nie znaleziono tej wersji.',
    'page.not_published':
      'Ta strona nigdy nie była opublikowana, więc nie ma opublikowanej wersji, do której można wrócić.',
    'page.revision_restored':
      'Ta wersja jest teraz wersją roboczą. Opublikowana strona nie została zmieniona.',
    'page.draft_matches_published':
      'Wersja robocza jest teraz zgodna z opublikowaną stroną.',
    'page.restore_failed':
      'Nie można przywrócić tej wersji jako wersji roboczej.',
    'page.revert_failed':
      'Nie można przywrócić wersji roboczej do stanu opublikowanej strony.',
    'page.version_restored_as_draft':
      'Wersja {version} jest teraz wersją roboczą. Opublikowana strona nie została zmieniona.',
    'page.unpublished_draft_retained':
      'Ta strona jest teraz wersją roboczą. Jej publiczna wersja została usunięta, a wersja robocza zachowana. Menu nie zostało zmienione.',
    'page.unpublish_context_missing':
      'Nie można zidentyfikować strony do wycofania z publikacji.',
    'page.page_mismatch':
      'Przesłana strona nie odpowiada stronie, która jest edytowana.',
    'page.current_version_required': 'Wymagana jest aktualna wersja.',
    'page.translation_review_complete':
      'Wszystkie przetłumaczone pola i bloki są sprawdzone.',
    'page.translation_review_optional':
      'Sprawdzenie jest opcjonalne. Tłumaczenie można teraz opublikować.',
    'page.translation_review_recommended':
      'Zalecane jest sprawdzenie. Potwierdź „opublikuj mimo to”, aby kontynuować.',
    'page.translation_review_acknowledged':
      'Ostrzeżenia dotyczące sprawdzenia przyjęto dla tej publikacji.',
    'page.translation_review_required':
      'Wymagane jest sprawdzenie. Oznacz każde przetłumaczone pole i blok jako sprawdzone przed publikacją.',
    'page.primary_language_required':
      'Nowe strony muszą być w języku głównym tej witryny.',
    'page.create_fields_required':
      'Wymagany jest nagłówek strony, wprowadzenie i adres strony.',
    'page.content_invalid':
      'Treść tej strony jest nieprawidłowa lub zbyt długa.',
    'page.slug_taken': 'Ten adres strony jest już używany.',
    'page.slug_invalid':
      'Adres strony może zawierać tylko małe litery, cyfry i łączniki.',
    'page.target_language_required':
      'Wybierz skonfigurowany język dla tłumaczenia.',
    'page.source_not_found': 'Nie znaleziono oryginału.',
    'page.translation_requires_original':
      'Tłumaczenie można utworzyć tylko na podstawie oryginału.',
    'page.translation_language_must_differ':
      'Język tłumaczenia musi się różnić od języka oryginału.',
    'page.translation_exists': 'To tłumaczenie już istnieje.',
    'page.translation_created_concurrently':
      'To tłumaczenie właśnie utworzono. Wczytaj ponownie, aby je zobaczyć.',
    'page.publish_scope_required':
      'Publikowanie nie jest dozwolone przy obecnym dostępie.',
    'page.heading_required': 'Wymagany jest nagłówek strony.',
    'page.body_contains_heading':
      'Treść strony nie może zawierać nagłówka strony. Użyj pola nagłówka strony.',
    'page.body_heading_level':
      'W treści strony używaj nagłówków drugiego i trzeciego poziomu.',
    'page.body_heading_order':
      'Nagłówek podsekcji musi następować po nagłówku sekcji.',
    'page.body_embed_not_allowed':
      'Aktywna treść, taka jak skrypty i osadzone ramki, jest niedozwolona w treści strony.',
    'page.hero_alt_missing':
      'Obraz główny potrzebuje opisu obrazu albo musi być oznaczony jako dekoracyjny.',
    'page.social_alt_missing':
      'Obraz do udostępniania potrzebuje opisu obrazu.',
    'page.body_image_alt_missing':
      'Każdy obraz w treści strony potrzebuje opisu obrazu albo pustego opisu celowo dekoracyjnego obrazu.',
    'page.video_label_missing':
      'Każdy film potrzebuje etykiety opisującej jego treść.',
    'page.video_captions_missing':
      'Każdy film potrzebuje pliku napisów w tej witrynie przed publikacją.',
    'page.video_captions_details_missing':
      'Plik napisów każdego filmu potrzebuje języka i etykiety.',
    'page.diagram_structure_invalid':
      'Diagram nie używa obsługiwanej struktury.',
    'page.diagram_invalid': 'Nie można odczytać tego diagramu: {detail}.',
    'page.link_malformed': 'Ten link jest nieprawidłowy: {href}.',
    'page.seo_title_warning':
      'Dodaj trafny tytuł w wynikach wyszukiwania. Na razie używany będzie nagłówek strony.',
    'page.meta_description_warning':
      'Dodaj opis w wynikach wyszukiwania. Na razie używane będzie wprowadzenie.',
    'page.field_too_short': {
      one: 'Wpisz co najmniej {count} znak: {label}.',
      few: 'Wpisz co najmniej {count} znaki: {label}.',
      many: 'Wpisz co najmniej {count} znaków: {label}.',
      other: 'Wpisz co najmniej {count} znaków: {label}.'
    },
    'page.field_too_long': {
      one: 'Wpisz co najwyżej {count} znak: {label}.',
      few: 'Wpisz co najwyżej {count} znaki: {label}.',
      many: 'Wpisz co najwyżej {count} znaków: {label}.',
      other: 'Wpisz co najwyżej {count} znaków: {label}.'
    },
    'page.field_below_minimum':
      'Ta wartość jest za mała: {label}. Minimum: {minimum}.',
    'page.field_above_maximum':
      'Ta wartość jest za duża: {label}. Maksimum: {maximum}.',
    'page.field_invalid': 'Ta wartość jest nieprawidłowa: {label}.',
    'page.field_invalid_value': 'Wybierz prawidłową wartość: {label}.',
    'page.field.h1': 'Nagłówek strony',
    'page.field.eyebrow': 'Nadtytuł',
    'page.field.introduction': 'Wprowadzenie',
    'page.field.bodyHtml': 'Treść strony',
    'page.field.structuredContent': 'Sekcje strony',
    'page.field.heroVariant': 'Układ obrazu głównego',
    'page.field.heroAlt': 'Opis obrazu głównego',
    'page.field.heroDecorative': 'Dekoracyjność obrazu głównego',
    'page.field.heroFocalX': 'Punkt ogniskowy obrazu głównego',
    'page.field.heroFocalY': 'Punkt ogniskowy obrazu głównego',
    'page.field.seoTitle': 'Tytuł w wynikach wyszukiwania',
    'page.field.metaDescription': 'Opis w wynikach wyszukiwania',
    'page.field.socialTitle': 'Tytuł udostępniania',
    'page.field.socialDescription': 'Opis udostępniania',
    'page.field.socialMediaId': 'Obraz do udostępniania',
    'page.field.socialImageAlt': 'Opis obrazu do udostępniania',
    'page.field.excludeFromSearch': 'Wykluczenie z wyników wyszukiwania',
    'page.field.translationBlockState': 'Postęp tłumaczenia',
    'page.field.translationFieldState': 'Postęp tłumaczenia',
    'page.field.lockVersion': 'Wersja'
  },
  de: {
    'page.database_not_configured': 'Die Datenbank ist nicht konfiguriert.',
    'page.publish_not_allowed':
      'Zum Veröffentlichen ist eine Berechtigung der Chefredaktion oder der Administration erforderlich.',
    'page.review_fields': 'Prüfen Sie die markierten Felder.',
    'page.review_fields_both_pages':
      'Prüfen Sie die markierten Felder auf beiden Seiten.',
    'page.not_found': 'Die Seite wurde nicht gefunden.',
    'page.pair_not_found': 'Dieses Seitenpaar wurde nicht gefunden.',
    'page.changed_elsewhere':
      'Diese Seite wurde an anderer Stelle geändert. Laden Sie sie neu und versuchen Sie es erneut.',
    'page.source_changed_elsewhere':
      'Das Original wurde geändert oder entfernt. Laden Sie es vor dem Speichern neu.',
    'page.source_changed':
      'Das Original wurde geändert. Lesen Sie es vor dem Fortfahren erneut.',
    'page.pair_changed_elsewhere':
      'Eine Seite dieses Seitenpaars wurde an anderer Stelle geändert. Laden Sie beide Seiten vor dem Speichern neu.',
    'page.pair_relationship_changed':
      'Die Beziehung zwischen diesen Seiten hat sich geändert. Laden Sie sie vor dem Speichern neu.',
    'page.pair_required': 'Beide Seiten des Paars sind erforderlich.',
    'page.hero_image_invalid': 'Wählen Sie ein Titelbild aus der Mediathek.',
    'page.social_image_invalid':
      'Wählen Sie ein Bild zum Teilen aus der Mediathek.',
    'page.hero_and_social_image_invalid':
      'Das Titelbild und das Bild zum Teilen müssen aus der Mediathek stammen.',
    'page.body_media_invalid':
      'Ein im Seitentext verwendeter Medien-Eintrag fehlt oder hat den falschen Typ.',
    'page.structured_media_invalid':
      'Ein in einem Abschnitt verwendeter Medien-Eintrag fehlt oder hat den falschen Typ.',
    'page.structured_content_invalid':
      'Der Inhalt dieser Seite hat nicht die erwartete Form.',
    'page.blocks_invalid':
      'Seitenblöcke sind hier nicht erlaubt oder passen nicht zu den Feldern ihrer Datenblöcke.',
    'page.kind_not_creatable':
      'Wählen Sie eine Seitenart, die diese Website für neue Seiten anbietet.',
    'page.slug_collection_route':
      'Unter {path} veröffentlicht eine Sammlung ihre Einträge, eine Seite dort würde mit ihr kollidieren. Wählen Sie eine andere Adresse.',
    'page.slug_redirected':
      'Von {path} führt bereits eine Weiterleitung weg, daher wäre eine Seite dort nicht erreichbar. Entfernen Sie zuerst die Weiterleitung oder wählen Sie eine andere Adresse.',
    'page.change_slug_not_allowed':
      'Zum Ändern einer Seitenadresse ist das Veröffentlichungsrecht nötig.',
    'page.home_slug_fixed':
      'Die Adresse der Startseite kann nicht geändert werden.',
    'page.change_slug_kind_unsupported':
      'Die Adresse dieser Inhaltsart wird in ihrer eigenen Ansicht geändert.',
    'page.slug_unchanged': 'Die Seite verwendet diese Adresse bereits.',
    'page.schedule_not_allowed':
      'Zum Planen einer Veröffentlichung ist das Veröffentlichungsrecht nötig.',
    'page.schedule_time_invalid':
      'Wählen Sie einen Zeitpunkt mindestens eine Minute und höchstens zwei Jahre in der Zukunft. Die Planung im Editor braucht JavaScript, um Ihre Zeitzone zu lesen.',
    'page.schedule_kind_unsupported':
      'Die Veröffentlichung dieser Inhaltsart wird in ihrer eigenen Ansicht geplant.',
    'page.not_scheduled': 'Für diese Seite ist keine Veröffentlichung geplant.',
    'page.schedule_changed_elsewhere':
      'Die geplante Veröffentlichung wurde an anderer Stelle geändert. Laden Sie die Seite neu, bevor Sie planen oder abbrechen.',
    'page.draft_saved': 'Entwurf gespeichert.',
    'page.published': 'Seite veröffentlicht.',
    'page.draft_saved_markup_removed':
      'Entwurf gespeichert, aber ein Teil seines Markups wurde entfernt.',
    'page.published_markup_removed':
      'Seite veröffentlicht, aber ein Teil ihres Markups wurde entfernt.',
    'page.pair_saved_markup_removed':
      'Beide Seiten gespeichert, aber ein Teil ihres Markups wurde entfernt.',
    'page.markup_removed':
      'Der Block „{block}“ verliert Markup, das kein Block dieser Website deklariert: {markup}.',
    'page.block_taken_apart':
      'Der Block „{block}“ bleibt nicht als Ganzes erhalten, weil kein Block dieser Website sein Markup deklariert: {markup}.',
    'page.markup_removal_unacknowledged':
      'Es wurde nichts gespeichert, weil das Speichern Blöcke auseinandernehmen würde, die jetzt auf der Seite stehen.',
    'page.version_restored_without_markup':
      'Der Entwurf entspricht wieder dieser Version, bis auf Markup, das ein Entwurf nicht enthalten darf. Es wurde aus diesen Blöcken entfernt: {blocks}.',
    'page.pair_drafts_saved': 'Beide Entwürfe gespeichert.',
    'page.pair_published': 'Beide Seiten veröffentlicht.',
    'page.pair_saved_selected_published':
      'Seitenpaar gespeichert und die ausgewählte Seite veröffentlicht.',
    'page.scheduled':
      'Der gespeicherte Entwurf ist zur Veröffentlichung geplant.',
    'page.schedule_cancelled':
      'Die geplante Veröffentlichung wurde aufgehoben.',
    'page.lock_version_required':
      'Laden Sie die Seite neu und versuchen Sie es noch einmal.',
    'page.publish_blocked':
      'Die Veröffentlichung ist blockiert, bis die aufgeführten Probleme behoben sind.',
    'page.publish_source_first':
      'Der Entwurf des Originals hat sich in diesem Arbeitsbereich geändert. Veröffentlichen Sie zuerst das Original oder beide Seiten gemeinsam.',
    'page.source_section_changed':
      'Die Abschnitte des Originals wurden geändert, ohne dass die Übersetzung entsprechend angepasst wurde.',
    'page.pair_drafts_required': 'Beide Seiten-Entwürfe sind erforderlich.',
    'page.page_draft_required':
      'Zum Speichern ist ein Seiten-Entwurf erforderlich.',
    'page.language_not_found': 'Die Sprache wurde nicht gefunden.',
    'page.unpublish_not_allowed':
      'Das Zurückziehen der Veröffentlichung erfordert eine Berechtigung der Chefredaktion oder der Administration.',
    'page.delete_not_allowed':
      'Das Löschen eines Seiten-Entwurfs erfordert Administratorzugriff.',
    'page.restore_not_allowed':
      'Das Wiederherstellen einer Version erfordert Administratorzugriff.',
    'page.delete_requires_unpublish':
      'Ziehen Sie diese Seite vor dem Löschen ihres Entwurfs aus der Veröffentlichung zurück.',
    'page.delete_requires_no_translations':
      'Entfernen Sie die Übersetzungen dieser Seite, bevor Sie das Original löschen.',
    'page.delete_restricted':
      'Endgültig löschen lassen sich nur Seiten, die im Editor erstellt wurden. Seiten, die die Website mitbringt, können Sie stattdessen zurückziehen.',
    'page.revision_not_found': 'Diese Version wurde nicht gefunden.',
    'page.not_published':
      'Diese Seite wurde noch nie veröffentlicht, es gibt also keine veröffentlichte Version, zu der Sie zurückkehren können.',
    'page.revision_restored':
      'Diese Version ist jetzt der Entwurf. Die veröffentlichte Seite wurde nicht geändert.',
    'page.draft_matches_published':
      'Der Entwurf stimmt jetzt mit der veröffentlichten Seite überein.',
    'page.restore_failed':
      'Diese Version konnte nicht als Entwurf wiederhergestellt werden.',
    'page.revert_failed':
      'Der Entwurf konnte nicht auf die veröffentlichte Seite zurückgesetzt werden.',
    'page.version_restored_as_draft':
      'Version {version} ist jetzt der Entwurf. Die veröffentlichte Seite wurde nicht geändert.',
    'page.unpublished_draft_retained':
      'Diese Seite ist jetzt ein Entwurf. Ihre öffentliche Version wurde entfernt und der Entwurf beibehalten. Das Menü wurde nicht geändert.',
    'page.unpublish_context_missing':
      'Die Seite konnte nicht für das Zurückziehen der Veröffentlichung identifiziert werden.',
    'page.page_mismatch':
      'Die übermittelte Seite stimmt nicht mit der Seite überein, die gerade bearbeitet wird.',
    'page.current_version_required': 'Eine aktuelle Version ist erforderlich.',
    'page.translation_review_complete':
      'Alle übersetzten Felder und Blöcke sind geprüft.',
    'page.translation_review_optional':
      'Die Prüfung ist optional. Die Übersetzung kann jetzt veröffentlicht werden.',
    'page.translation_review_recommended':
      'Eine Prüfung wird empfohlen. Bestätigen Sie „trotzdem veröffentlichen“, um fortzufahren.',
    'page.translation_review_acknowledged':
      'Die Prüfungswarnungen wurden für diese Veröffentlichung akzeptiert.',
    'page.translation_review_required':
      'Eine Prüfung ist erforderlich. Markieren Sie jedes übersetzte Feld und jeden Block vor der Veröffentlichung als geprüft.',
    'page.primary_language_required':
      'Neue Seiten müssen in der Hauptsprache dieser Website verfasst sein.',
    'page.create_fields_required':
      'Eine Seitenüberschrift, eine Einleitung und eine Seitenadresse sind erforderlich.',
    'page.content_invalid': 'Dieser Seiteninhalt ist ungültig oder zu lang.',
    'page.slug_taken': 'Diese Seitenadresse wird bereits verwendet.',
    'page.slug_invalid':
      'Die Seitenadresse darf nur Kleinbuchstaben, Ziffern und Bindestriche enthalten.',
    'page.target_language_required':
      'Wählen Sie eine konfigurierte Sprache für die Übersetzung.',
    'page.source_not_found': 'Das Original wurde nicht gefunden.',
    'page.translation_requires_original':
      'Eine Übersetzung kann nur vom Original erstellt werden.',
    'page.translation_language_must_differ':
      'Die Sprache der Übersetzung muss sich von der Sprache des Originals unterscheiden.',
    'page.translation_exists': 'Diese Übersetzung existiert bereits.',
    'page.translation_created_concurrently':
      'Diese Übersetzung wurde gerade erstellt. Laden Sie die Seite neu, um sie zu sehen.',
    'page.publish_scope_required':
      'Das Veröffentlichen ist mit Ihrem aktuellen Zugriff nicht erlaubt.',
    'page.heading_required': 'Eine Seitenüberschrift ist erforderlich.',
    'page.body_contains_heading':
      'Der Seitentext darf die Seitenüberschrift nicht enthalten. Verwenden Sie das Feld für die Seitenüberschrift.',
    'page.body_heading_level':
      'Verwenden Sie im Seitentext Überschriften der zweiten und dritten Ebene.',
    'page.body_heading_order':
      'Eine Überschrift für einen Unterabschnitt muss auf eine Abschnittsüberschrift folgen.',
    'page.body_embed_not_allowed':
      'Aktive Inhalte wie Skripte und eingebettete Frames sind im Seitentext nicht erlaubt.',
    'page.hero_alt_missing':
      'Das Titelbild benötigt eine Bildbeschreibung oder muss als dekorativ markiert sein.',
    'page.social_alt_missing':
      'Das Bild zum Teilen benötigt eine Bildbeschreibung.',
    'page.body_image_alt_missing':
      'Jedes Bild im Seitentext benötigt eine Bildbeschreibung oder eine leere Beschreibung für eine absichtlich dekorative Darstellung.',
    'page.video_label_missing':
      'Jedes Video benötigt eine beschreibende Bezeichnung.',
    'page.video_captions_missing':
      'Jedes Video benötigt vor der Veröffentlichung eine Untertiteldatei auf dieser Website.',
    'page.video_captions_details_missing':
      'Die Untertiteldatei jedes Videos benötigt eine Sprache und eine Bezeichnung.',
    'page.diagram_structure_invalid':
      'Ein Diagramm verwendet nicht die unterstützte Struktur.',
    'page.diagram_invalid':
      'Dieses Diagramm konnte nicht gelesen werden: {detail}.',
    'page.link_malformed': 'Dieser Link ist ungültig: {href}.',
    'page.seo_title_warning':
      'Fügen Sie einen gezielten Titel für die Suchergebnisse hinzu. Bis dahin wird die Seitenüberschrift verwendet.',
    'page.meta_description_warning':
      'Fügen Sie eine Beschreibung für die Suchergebnisse hinzu. Bis dahin wird die Einleitung verwendet.',
    'page.field_too_short': {
      one: 'Geben Sie mindestens {count} Zeichen ein: {label}.',
      other: 'Geben Sie mindestens {count} Zeichen ein: {label}.'
    },
    'page.field_too_long': {
      one: 'Geben Sie höchstens {count} Zeichen ein: {label}.',
      other: 'Geben Sie höchstens {count} Zeichen ein: {label}.'
    },
    'page.field_below_minimum':
      'Dieser Wert ist zu klein: {label}. Mindestwert: {minimum}.',
    'page.field_above_maximum':
      'Dieser Wert ist zu groß: {label}. Höchstwert: {maximum}.',
    'page.field_invalid': 'Dieser Wert ist ungültig: {label}.',
    'page.field_invalid_value': 'Wählen Sie einen gültigen Wert: {label}.',
    'page.field.h1': 'Seitenüberschrift',
    'page.field.eyebrow': 'Dachzeile',
    'page.field.introduction': 'Einleitung',
    'page.field.bodyHtml': 'Seitentext',
    'page.field.structuredContent': 'Seitenabschnitte',
    'page.field.heroVariant': 'Layout des Titelbilds',
    'page.field.heroAlt': 'Beschreibung des Titelbilds',
    'page.field.heroDecorative': 'Dekorativität des Titelbilds',
    'page.field.heroFocalX': 'Brennpunkt des Titelbilds',
    'page.field.heroFocalY': 'Brennpunkt des Titelbilds',
    'page.field.seoTitle': 'Titel in den Suchergebnissen',
    'page.field.metaDescription': 'Beschreibung in den Suchergebnissen',
    'page.field.socialTitle': 'Titel zum Teilen',
    'page.field.socialDescription': 'Beschreibung zum Teilen',
    'page.field.socialMediaId': 'Bild zum Teilen',
    'page.field.socialImageAlt': 'Beschreibung des Bildes zum Teilen',
    'page.field.excludeFromSearch': 'Ausschluss von den Suchergebnissen',
    'page.field.translationBlockState': 'Übersetzungsfortschritt',
    'page.field.translationFieldState': 'Übersetzungsfortschritt',
    'page.field.lockVersion': 'Version'
  }
});
