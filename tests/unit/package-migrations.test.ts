import { describe, expect, it } from 'vitest';
import {
  planPackageMigrations,
  type PackageMigrationManifest
} from '@carlinacms/core/migrations';

const checksumA = 'a'.repeat(64);
const checksumB = 'b'.repeat(64);
const checksumC = 'c'.repeat(64);
const safety = {
  backup: {
    required: true,
    maxAgeHours: 24,
    restoreVerificationRequired: true
  },
  preflight: {
    file: 'migrations/0001.preflight.sql',
    checksum: checksumA
  },
  postflight: {
    file: 'migrations/0001.postflight.sql',
    checksum: checksumB
  },
  rollback: {
    file: 'migrations/0001.rollback.sql',
    checksum: checksumC
  },
  postRollback: {
    file: 'migrations/0001.post-rollback.sql',
    checksum: checksumA
  }
} as const;

const manifests: PackageMigrationManifest[] = [
  {
    formatVersion: 1,
    owner: '@carlinacms/core',
    schemaVersion: 2,
    migrations: [
      {
        id: '@carlinacms/core:0001',
        introducedIn: '0.2.0',
        checksum: checksumA,
        file: 'migrations/0001.sql',
        safety
      }
    ]
  },
  {
    formatVersion: 1,
    owner: '@carlinacms/module-example',
    schemaVersion: 2,
    migrations: [
      {
        id: '@carlinacms/module-example:0002',
        introducedIn: '0.2.0',
        checksum: checksumC,
        file: 'migrations/0002.sql',
        dependsOn: ['@carlinacms/module-example:0001'],
        safety
      },
      {
        id: '@carlinacms/module-example:0001',
        introducedIn: '0.1.0',
        checksum: checksumB,
        file: 'migrations/0001.sql',
        dependsOn: ['@carlinacms/core:0001'],
        safety
      }
    ]
  }
];

describe('package migration planning', () => {
  it('orders migrations deterministically across owners', () => {
    expect(planPackageMigrations(manifests).map((item) => item.id)).toEqual([
      '@carlinacms/core:0001',
      '@carlinacms/module-example:0001',
      '@carlinacms/module-example:0002'
    ]);
  });

  it('returns only migrations after the verified ledger state', () => {
    expect(
      planPackageMigrations(manifests, [
        {
          id: '@carlinacms/core:0001',
          owner: '@carlinacms/core',
          packageVersion: '0.2.0',
          checksum: checksumA
        }
      ]).map((item) => item.id)
    ).toEqual([
      '@carlinacms/module-example:0001',
      '@carlinacms/module-example:0002'
    ]);
  });

  it('rejects checksum drift, missing dependencies, and cycles', () => {
    expect(() =>
      planPackageMigrations(manifests, [
        {
          id: '@carlinacms/core:0001',
          owner: '@carlinacms/core',
          packageVersion: '0.2.0',
          checksum: 'd'.repeat(64)
        }
      ])
    ).toThrow(/drifted/);

    expect(() =>
      planPackageMigrations([
        {
          ...manifests[0],
          migrations: [
            {
              ...manifests[0].migrations[0],
              dependsOn: ['@carlinacms/core:missing']
            }
          ]
        }
      ])
    ).toThrow(/unknown/);

    expect(() =>
      planPackageMigrations([
        {
          ...manifests[0],
          migrations: [
            {
              ...manifests[0].migrations[0],
              dependsOn: ['@carlinacms/core:0002']
            },
            {
              id: '@carlinacms/core:0002',
              introducedIn: '0.2.0',
              checksum: checksumB,
              file: 'migrations/0002.sql',
              dependsOn: ['@carlinacms/core:0001'],
              safety
            }
          ]
        }
      ])
    ).toThrow(/cycle/);
  });

  it('rejects ambiguous owners and incomplete immutable metadata', () => {
    expect(() => planPackageMigrations([manifests[0], manifests[0]])).toThrow(
      /Duplicate package migration manifest/
    );

    expect(() =>
      planPackageMigrations([
        {
          ...manifests[0],
          migrations: [
            {
              ...manifests[0].migrations[0],
              introducedIn: 'latest'
            }
          ]
        }
      ])
    ).toThrow(/Invalid package migration/);
  });

  it('requires adoption proof coverage to be complete, local, and nested', () => {
    const first = manifests[0].migrations[0];
    const second = {
      id: '@carlinacms/core:0002',
      introducedIn: '0.2.0',
      checksum: checksumB,
      file: 'migrations/0002.sql',
      dependsOn: [first.id],
      safety
    };
    const third = {
      id: '@carlinacms/core:0003',
      introducedIn: '0.2.0',
      checksum: checksumC,
      file: 'migrations/0003.sql',
      dependsOn: [second.id],
      safety
    };
    const adoption = {
      coversPostflightOf: [first.id, second.id, third.id],
      postflight: {
        file: 'migrations/0003.adoption-postflight.sql',
        checksum: checksumA
      }
    };
    const unrelated = {
      id: '@carlinacms/core:0099',
      introducedIn: '0.2.0',
      checksum: checksumA,
      file: 'migrations/0099.sql',
      safety
    };
    const valid = {
      ...manifests[0],
      migrations: [
        first,
        second,
        {
          ...third,
          adoption
        }
      ]
    };
    expect(planPackageMigrations([valid]).map((item) => item.id)).toEqual([
      first.id,
      second.id,
      third.id
    ]);

    for (const postflight of [
      {
        file: '../outside.sql',
        checksum: checksumA
      },
      {
        file: 'migrations/0003.adoption-postflight.sql',
        checksum: 'not-a-checksum'
      }
    ]) {
      expect(() =>
        planPackageMigrations([
          {
            ...valid,
            migrations: [
              first,
              second,
              {
                ...third,
                adoption: {
                  ...adoption,
                  postflight
                }
              }
            ]
          }
        ])
      ).toThrow(/Invalid adoption contract/);
    }

    expect(() =>
      planPackageMigrations([
        {
          ...valid,
          migrations: [
            first,
            second,
            {
              ...third,
              adoption: {
                ...adoption,
                coversPostflightOf: [first.id, second.id]
              }
            }
          ]
        }
      ])
    ).toThrow(/Invalid adoption contract/);

    expect(() =>
      planPackageMigrations([
        {
          ...valid,
          migrations: [
            first,
            second,
            {
              ...third,
              adoption: {
                ...adoption,
                coversPostflightOf: [third.id, third.id]
              }
            }
          ]
        }
      ])
    ).toThrow(/Invalid adoption contract/);

    expect(() =>
      planPackageMigrations([
        {
          ...valid,
          migrations: [
            first,
            second,
            unrelated,
            {
              ...third,
              adoption: {
                ...adoption,
                coversPostflightOf: [unrelated.id, third.id]
              }
            }
          ]
        }
      ])
    ).toThrow(/same-owner transitive/);

    expect(() =>
      planPackageMigrations([
        {
          ...valid,
          migrations: [
            first,
            second,
            {
              ...third,
              adoption: {
                ...adoption,
                coversPostflightOf: [
                  '@carlinacms/module-example:0001',
                  third.id
                ]
              }
            }
          ]
        },
        manifests[1]
      ])
    ).toThrow(/same-owner transitive/);

    const fourth = {
      id: '@carlinacms/core:0004',
      introducedIn: '0.2.0',
      checksum: checksumA,
      file: 'migrations/0004.sql',
      dependsOn: [third.id],
      safety,
      adoption: {
        coversPostflightOf: [first.id, third.id, '@carlinacms/core:0004'],
        postflight: {
          file: 'migrations/0004.adoption-postflight.sql',
          checksum: checksumB
        }
      }
    };
    expect(() =>
      planPackageMigrations([
        {
          ...valid,
          migrations: [...valid.migrations, fourth]
        }
      ])
    ).toThrow(/overlaps without a complete supersession/);

    const fifth = {
      ...fourth,
      id: '@carlinacms/core:0005',
      file: 'migrations/0005.sql',
      dependsOn: [third.id],
      adoption: {
        ...fourth.adoption,
        coversPostflightOf: [
          first.id,
          second.id,
          third.id,
          '@carlinacms/core:0005'
        ]
      }
    };
    expect(() =>
      planPackageMigrations([
        {
          ...valid,
          migrations: [...valid.migrations, fourth, fifth]
        }
      ])
    ).toThrow(/overlaps without a complete supersession/);
  });
});
