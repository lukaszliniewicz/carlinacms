/**
 * The default result copy of the localized record store.
 *
 * A module passes its own strings for any message whose wording names its
 * records; the remaining defaults stay neutral English.
 */
export interface LocalizedRecordStoreMessages {
  databaseNotConfigured: string;
  unknownLocale: string;
  createPrimaryLocaleOnly: string;
  publishRequiresAdmin: string;
  missingLockVersion: string;
  notFound: string;
  saveConflict: string;
  sourceConflict: string;
  groupSaveConflict: string;
  targetLocale: string;
  sourceNotFound: string;
  sourceLockConflict: string;
  translationFromPrimary: string;
  translationExists: string;
  translationCreateConflict: string;
  reorderPayload: string;
  reorderListChanged: string;
  reorderLockConflict: string;
  reorderConflict: string;
  removeRequiresAdmin: string;
  removeDependants: string;
  removeConflict: string;
  slugTaken: string;
  unpublishNotPublished: string;
  unpublishConflict: string;
  localeFull: string;
}

export const defaultLocalizedRecordMessages: LocalizedRecordStoreMessages = {
  databaseNotConfigured: 'The database is not configured.',
  unknownLocale: 'Unknown configured locale.',
  createPrimaryLocaleOnly:
    'Create new records in the primary source language, then add translations.',
  // Key name kept for compatibility with module message overrides; the
  // gate is now publisher-or-admin.
  publishRequiresAdmin: 'Publisher access is required to publish this record.',
  missingLockVersion: 'Read this record first and send its lockVersion.',
  notFound: 'Record not found.',
  saveConflict: 'This record changed elsewhere. Read it again before saving.',
  sourceConflict:
    'The source record changed or was removed. Read this translation again.',
  groupSaveConflict:
    'A record changed while the translation group was being saved. Read it again before retrying.',
  targetLocale: 'Choose a configured target language.',
  sourceNotFound: 'The source record was not found.',
  sourceLockConflict:
    'The source record changed. Read it again before creating a translation.',
  translationFromPrimary:
    'Create translations directly from the primary source record.',
  translationExists: 'That translation already exists.',
  translationCreateConflict: 'That translation was created concurrently.',
  reorderPayload:
    'Send every record once with its current lockVersion, in the desired order.',
  reorderListChanged: 'The list changed. Read it again before reordering.',
  reorderLockConflict:
    'A record changed. Read the list again before reordering.',
  reorderConflict:
    'The list changed while it was being reordered. Read it again before retrying.',
  removeRequiresAdmin:
    'Administrator access is required to remove this record.',
  removeDependants:
    'Remove this record’s translated records before removing the primary source record.',
  removeConflict:
    'This record changed elsewhere. Read it again before removing it.',
  slugTaken:
    'Another record in this language already uses that slug. Choose another one.',
  unpublishNotPublished: 'This record is not published.',
  unpublishConflict:
    'This record changed elsewhere. Read it again before unpublishing it.',
  localeFull:
    'This list already holds as many records in this language as it can.'
};
