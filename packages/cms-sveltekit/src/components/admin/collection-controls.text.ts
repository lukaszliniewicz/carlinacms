import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/**
 * Words for a structured list's item controls, in the page editor and in
 * place. `{item}` is the site's name for one item, already in the interface
 * language; Polish and German put it after a colon so its case never has to
 * change.
 */
export const collectionControlsText = defineInterfaceText({
  en: {
    moveUp: 'Move {item} up',
    moveDown: 'Move {item} down',
    moveLeft: 'Move {item} left',
    moveRight: 'Move {item} right',
    remove: 'Remove {item}',
    add: 'Add {item}'
  },
  pl: {
    moveUp: 'Przesuń w górę: {item}',
    moveDown: 'Przesuń w dół: {item}',
    moveLeft: 'Przesuń w lewo: {item}',
    moveRight: 'Przesuń w prawo: {item}',
    remove: 'Usuń: {item}',
    add: 'Dodaj: {item}'
  },
  de: {
    moveUp: 'Nach oben verschieben: {item}',
    moveDown: 'Nach unten verschieben: {item}',
    moveLeft: 'Nach links verschieben: {item}',
    moveRight: 'Nach rechts verschieben: {item}',
    remove: 'Entfernen: {item}',
    add: 'Hinzufügen: {item}'
  }
});
