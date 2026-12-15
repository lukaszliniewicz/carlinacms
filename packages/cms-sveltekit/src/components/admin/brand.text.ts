import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Words for the Brand screen: organisation details and brand media. */
export const brandText = defineInterfaceText({
  en: {
    pageTitle: 'Brand | {site} editor',
    eyebrow: 'Site identity',
    heading: 'Brand',
    introduction:
      'Manage declared logos and organisation identity. Media remains in the library and active choices are protected from deletion.',
    organization: 'Organisation',
    name: 'Name',
    countryCode: 'Country code',
    contactType: 'Contact type',
    brandMedia: 'Brand media',
    useSiteImage: 'Use the site image',
    fromMediaLibrary: 'From the media library',
    fixedSiteImage: 'Fixed site image',
    chooseAnotherImage: 'Choose another image',
    chooseFromMedia: 'Choose from media',
    rasterMinimum: 'Raster images at least {width} × {height}px',
    svgScales: 'Sanitised SVG scales without a raster pixel minimum',
    decorativeImage: 'This image is decorative',
    imageDescription: 'Image description: {language}',
    brandChecks: 'Brand checks',
    saveBrand: 'Save brand'
  },
  pl: {
    pageTitle: 'Marka | Edytor witryny {site}',
    eyebrow: 'Tożsamość witryny',
    heading: 'Marka',
    introduction:
      'Zarządzaj zadeklarowanymi logotypami i tożsamością organizacji. Media pozostają w bibliotece, a aktywne wybory są chronione przed usunięciem.',
    organization: 'Organizacja',
    name: 'Nazwa',
    countryCode: 'Kod kraju',
    contactType: 'Rodzaj kontaktu',
    brandMedia: 'Media marki',
    useSiteImage: 'Użyj obrazu witryny',
    fromMediaLibrary: 'Z biblioteki mediów',
    fixedSiteImage: 'Stały obraz witryny',
    chooseAnotherImage: 'Wybierz inny obraz',
    chooseFromMedia: 'Wybierz media',
    rasterMinimum:
      'Obrazy rastrowe o rozmiarze co najmniej {width} × {height}px',
    svgScales:
      'Wyczyszczone pliki SVG skalują się bez minimalnego rozmiaru w pikselach',
    decorativeImage: 'Ten obraz jest dekoracyjny',
    imageDescription: 'Opis obrazu: {language}',
    brandChecks: 'Sprawdzenia marki',
    saveBrand: 'Zapisz markę'
  },
  de: {
    pageTitle: 'Marke | Editor für {site}',
    eyebrow: 'Identität der Website',
    heading: 'Marke',
    introduction:
      'Verwalten Sie die deklarierten Logos und die Identität der Organisation. Die Medien bleiben in der Mediathek, und aktive Auswahlen sind vor dem Löschen geschützt.',
    organization: 'Organisation',
    name: 'Name',
    countryCode: 'Ländercode',
    contactType: 'Kontaktart',
    brandMedia: 'Medien der Marke',
    useSiteImage: 'Bild der Website verwenden',
    fromMediaLibrary: 'Aus der Mediathek',
    fixedSiteImage: 'Festes Bild der Website',
    chooseAnotherImage: 'Anderes Bild auswählen',
    chooseFromMedia: 'Medien auswählen',
    rasterMinimum: 'Rasterbilder mit mindestens {width} × {height}px',
    svgScales: 'Bereinigte SVG skaliert ohne Mindestgröße in Pixeln',
    decorativeImage: 'Dieses Bild ist dekorativ',
    imageDescription: 'Bildbeschreibung: {language}',
    brandChecks: 'Prüfungen der Marke',
    saveBrand: 'Marke speichern'
  }
});
