import { describe, expect, it } from 'vitest';
import { localizedRecordSnapshotHash } from '@carlinacms/sveltekit/server/records';

// The default hash of a module that does not pass its own. A change of key
// order, encoding or normalisation must change these literals.
describe('localized record snapshot hash', () => {
  const snapshot = {
    name: 'Source name',
    summary: 'First paragraph\n\nSecond   paragraph',
    biographyHtml: '<p>Source biography</p>',
    portraitAlt: 'Portrait of the source person'
  };

  it('produces a literal sha256 of the fixed snapshot', () => {
    expect(localizedRecordSnapshotHash(snapshot)).toBe(
      '2a054d30a53a246128a938a9974e91765e855fdfd89c3ca76ac9a2b71ed62b78'
    );
    expect(localizedRecordSnapshotHash({ ...snapshot, name: 'Café' })).toBe(
      '11dca33eb7fb536d57994ab0bb786c48a74bc3bcfadb24073925e08e74d4e6eb'
    );
  });

  it('sorts keys so insertion order never changes a stored hash', () => {
    expect(
      localizedRecordSnapshotHash({
        portraitAlt: snapshot.portraitAlt,
        biographyHtml: snapshot.biographyHtml,
        summary: snapshot.summary,
        name: snapshot.name
      })
    ).toBe(localizedRecordSnapshotHash(snapshot));
  });
});
