import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Words for the admin redirects screen: old and new addresses and their status. */
export const redirectsText = defineInterfaceText({
  en: {
    pageTitle: 'Redirects | {site} editor',
    structure: 'Structure',
    title: 'Redirects',
    introduction:
      'Keep old addresses working when content moves. Redirects that are switched off stay available to switch on again later.',
    addRedirect: 'Add redirect',
    oldAddress: 'Old address',
    newAddress: 'New address',
    oldAddressPlaceholder: '/language/old-address',
    newAddressPlaceholder: '/language/new-address',
    status: 'Status',
    active: 'Active',
    permanent: 'Permanent',
    temporary: 'Temporary',
    permanentWithCode: 'Permanent ({code})',
    temporaryWithCode: 'Temporary ({code})',
    existingRedirects: 'Existing redirects',
    deactivate: 'Deactivate',
    activate: 'Activate'
  },
  pl: {
    pageTitle: 'Przekierowania | Edytor witryny {site}',
    structure: 'Struktura',
    title: 'Przekierowania',
    introduction:
      'Zachowaj działanie starych adresów po przeniesieniu treści. Wyłączone przekierowania pozostaną dostępne do ponownego włączenia.',
    addRedirect: 'Dodaj przekierowanie',
    oldAddress: 'Stary adres',
    newAddress: 'Nowy adres',
    oldAddressPlaceholder: '/język/stary-adres',
    newAddressPlaceholder: '/język/nowy-adres',
    status: 'Status',
    active: 'Aktywne',
    permanent: 'Stałe',
    temporary: 'Tymczasowe',
    permanentWithCode: 'Stałe ({code})',
    temporaryWithCode: 'Tymczasowe ({code})',
    existingRedirects: 'Istniejące przekierowania',
    deactivate: 'Dezaktywuj',
    activate: 'Aktywuj'
  },
  de: {
    pageTitle: 'Weiterleitungen | Editor für {site}',
    structure: 'Struktur',
    title: 'Weiterleitungen',
    introduction:
      'Behalten Sie alte Adressen bei, wenn Inhalte verschoben werden. Deaktivierte Weiterleitungen bleiben für eine spätere Aktivierung verfügbar.',
    addRedirect: 'Weiterleitung hinzufügen',
    oldAddress: 'Alte Adresse',
    newAddress: 'Neue Adresse',
    oldAddressPlaceholder: '/sprache/alte-adresse',
    newAddressPlaceholder: '/sprache/neue-adresse',
    status: 'Status',
    active: 'Aktiv',
    permanent: 'Permanent',
    temporary: 'Temporär',
    permanentWithCode: 'Permanent ({code})',
    temporaryWithCode: 'Temporär ({code})',
    existingRedirects: 'Vorhandene Weiterleitungen',
    deactivate: 'Deaktivieren',
    activate: 'Aktivieren'
  }
});
