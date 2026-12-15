import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/**
 * The block palette: its chrome, its four categories and a label and
 * description for each built-in block kind. The English label and
 * description entries match the block kit in
 * packages/cms-core/src/block-kit.ts, except the Mermaid diagram
 * description, which drops a developer word the guide bans. Blocks from
 * modules and sites keep their own labels and are not translated here.
 */
export const blockPaletteText = defineInterfaceText({
  en: {
    title: 'Add block',
    eyebrow: 'Block palette',
    closePalette: 'Close block palette',
    placeBlockOn: 'Place block on',
    scopeBoth: 'Both pages',
    scopeSource: 'Original',
    scopeTarget: 'Translation',
    scopePage: 'Page',
    help: 'Drag a block to an exact position, or select it to place it after the current block.',
    importCategory: 'Import',
    importWordTitle: 'Import a Word document',
    wordDocument: 'Word document',
    wordDocumentDescription: 'Turn a Word document into editable blocks',
    addBlockForLabel: 'Add: {label}',
    alreadyPresent: 'Already present in this placement: {label}',
    alreadyOnPage: 'Already on this page',
    categoryText: 'Text',
    categoryFeature: 'Feature',
    categoryMedia: 'Media',
    categoryManaged: 'Managed',
    paragraphLabel: 'Paragraph',
    paragraphDescription: 'Plain body text.',
    heading2Label: 'Heading 2',
    heading2Description: 'A page section heading.',
    heading3Label: 'Heading 3',
    heading3Description: 'A subheading within a section.',
    bulletListLabel: 'Bulleted list',
    bulletListDescription: 'A list of related items, with bullets.',
    orderedListLabel: 'Numbered list',
    orderedListDescription: 'A list of steps or ranked items, with numbers.',
    blockquoteLabel: 'Blockquote',
    blockquoteDescription: 'Quoted text within the page flow.',
    codeLabel: 'Code block',
    codeDescription:
      'Code shown exactly as written, with an optional programming language.',
    mermaidLabel: 'Mermaid diagram',
    mermaidDescription:
      'An editable diagram defined as text and rendered on demand.',
    tableLabel: 'Table',
    tableDescription: 'Editable rows, columns, and header cells.',
    addressLabel: 'Address',
    addressDescription: 'Contact or location details.',
    highlightLabel: 'Highlight',
    highlightDescription: 'An accent message with an optional link.',
    quoteCardLabel: 'Quote card',
    quoteCardDescription: 'A featured quotation with attribution.',
    figureLabel: 'Media',
    figureDescription:
      'One image or video from the media library, with a description, a caption, the point that stays in view and its proportions.',
    galleryLabel: 'Media gallery',
    galleryDescription:
      'Images and videos from the media library that open large when selected.'
  },
  pl: {
    title: 'Dodaj blok',
    eyebrow: 'Paleta bloków',
    closePalette: 'Zamknij paletę bloków',
    placeBlockOn: 'Umieść blok na',
    scopeBoth: 'Obie strony',
    scopeSource: 'Oryginał',
    scopeTarget: 'Tłumaczenie',
    scopePage: 'Strona',
    help: 'Przeciągnij blok w dokładne miejsce albo wybierz go, aby umieścić go po bieżącym bloku.',
    importCategory: 'Import',
    importWordTitle: 'Importuj dokument Word',
    wordDocument: 'Dokument Word',
    wordDocumentDescription: 'Zamień dokument Word na edytowalne bloki',
    addBlockForLabel: 'Dodaj: {label}',
    alreadyPresent: 'Już jest w tym miejscu: {label}',
    alreadyOnPage: 'Już na tej stronie',
    categoryText: 'Tekst',
    categoryFeature: 'Funkcje',
    categoryMedia: 'Media',
    categoryManaged: 'Zarządzane',
    paragraphLabel: 'Akapit',
    paragraphDescription: 'Zwykły tekst główny.',
    heading2Label: 'Nagłówek 2',
    heading2Description: 'Nagłówek sekcji strony.',
    heading3Label: 'Nagłówek 3',
    heading3Description: 'Nagłówek podsekcji w sekcji.',
    bulletListLabel: 'Lista punktowana',
    bulletListDescription: 'Lista powiązanych elementów, z punktami.',
    orderedListLabel: 'Lista numerowana',
    orderedListDescription:
      'Lista kroków lub elementów według kolejności, z numerami.',
    blockquoteLabel: 'Cytat blokowy',
    blockquoteDescription: 'Tekst cytowany w układzie strony.',
    codeLabel: 'Blok kodu',
    codeDescription:
      'Kod pokazywany dokładnie tak, jak napisano, z opcjonalnym językiem programowania.',
    mermaidLabel: 'Diagram Mermaid',
    mermaidDescription:
      'Edytowalny diagram definiowany tekstowo, renderowany na żądanie.',
    tableLabel: 'Tabela',
    tableDescription: 'Edytowalne wiersze, kolumny i komórki nagłówkowe.',
    addressLabel: 'Adres',
    addressDescription: 'Szczegóły kontaktowe lub lokalizacyjne.',
    highlightLabel: 'Wyróżnienie',
    highlightDescription: 'Wyróżniona wiadomość z opcjonalnym linkiem.',
    quoteCardLabel: 'Karta cytatu',
    quoteCardDescription: 'Wyróżniony cytat z przypisaniem.',
    figureLabel: 'Media',
    figureDescription:
      'Obraz lub wideo z biblioteki mediów, z opisem, podpisem, punktem, który pozostaje w polu widzenia, i proporcjami.',
    galleryLabel: 'Galeria mediów',
    galleryDescription:
      'Obrazy i wideo z biblioteki mediów, które po wybraniu powiększają się.'
  },
  de: {
    title: 'Block hinzufügen',
    eyebrow: 'Blockpalette',
    closePalette: 'Blockpalette schließen',
    placeBlockOn: 'Block platzieren auf',
    scopeBoth: 'Beide Seiten',
    scopeSource: 'Original',
    scopeTarget: 'Übersetzung',
    scopePage: 'Seite',
    help: 'Ziehen Sie einen Block an eine genaue Position oder wählen Sie ihn aus, um ihn nach dem aktuellen Block einzufügen.',
    importCategory: 'Import',
    importWordTitle: 'Word-Dokument importieren',
    wordDocument: 'Word-Dokument',
    wordDocumentDescription:
      'Ein Word-Dokument in bearbeitbare Blöcke umwandeln',
    addBlockForLabel: 'Hinzufügen: {label}',
    alreadyPresent: 'Bereits in dieser Platzierung vorhanden: {label}',
    alreadyOnPage: 'Bereits auf dieser Seite',
    categoryText: 'Text',
    categoryFeature: 'Funktionen',
    categoryMedia: 'Medien',
    categoryManaged: 'Verwaltet',
    paragraphLabel: 'Absatz',
    paragraphDescription: 'Einfacher Fließtext.',
    heading2Label: 'Überschrift 2',
    heading2Description: 'Überschrift eines Seitenabschnitts.',
    heading3Label: 'Überschrift 3',
    heading3Description: 'Eine Unterüberschrift innerhalb eines Abschnitts.',
    bulletListLabel: 'Aufzählung',
    bulletListDescription:
      'Eine Liste zusammenhängender Einträge mit Aufzählungszeichen.',
    orderedListLabel: 'Nummerierte Liste',
    orderedListDescription:
      'Eine Liste von Schritten oder geordneten Einträgen mit Nummern.',
    blockquoteLabel: 'Blockzitat',
    blockquoteDescription: 'Zitierter Text im Seitenfluss.',
    codeLabel: 'Codeblock',
    codeDescription:
      'Code, der genau wie geschrieben angezeigt wird, mit optionaler Programmiersprache.',
    mermaidLabel: 'Mermaid-Diagramm',
    mermaidDescription:
      'Ein bearbeitbares, als Text definiertes Diagramm, das bei Bedarf gerendert wird.',
    tableLabel: 'Tabelle',
    tableDescription: 'Bearbeitbare Zeilen, Spalten und Kopfzellen.',
    addressLabel: 'Adresse',
    addressDescription: 'Kontakt- oder Standortangaben.',
    highlightLabel: 'Hervorhebung',
    highlightDescription: 'Eine hervorgehobene Nachricht mit optionalem Link.',
    quoteCardLabel: 'Zitatkarte',
    quoteCardDescription: 'Ein hervorgehobenes Zitat mit Urheberangabe.',
    figureLabel: 'Medien',
    figureDescription:
      'Ein Bild oder Video aus der Mediathek, mit Beschreibung, Bildunterschrift, dem Punkt, der im Bild bleibt, und seinem Seitenverhältnis.',
    galleryLabel: 'Mediengalerie',
    galleryDescription:
      'Bilder und Videos aus der Mediathek, die bei Auswahl in Großansicht geöffnet werden.'
  }
});
