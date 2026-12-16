import { describe, expect, it } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  findOperationTransportGaps,
  registeredMessageDefaults,
  registeredMessageKeys,
  type CmsModule,
  type OperationDefinition
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { getCmsRegistry } from '$lib/site/registry';
import { validateRuntimeConfiguration } from '@carlinacms/sveltekit/server/runtime-config';
import { northstarSiteModule } from '$lib/site/module';
import {
  defaultPageEditorProfile,
  pageEditorFieldEnabled
} from '@carlinacms/core/page-editor-profile';

const moduleDefinition = (
  id: string,
  overrides: Partial<CmsModule> = {}
): CmsModule => ({
  id,
  label: id,
  version: '1.0.0',
  engineVersion: `^${CMS_ENGINE_VERSION}`,
  ...overrides
});

const staffReadPolicy = {
  audiences: ['staff'],
  role: 'editor',
  scopes: [],
  sideEffect: 'none',
  idempotency: 'none',
  optimisticLock: false,
  dataClassification: 'internal',
  automation: 'automatic'
} as const;

describe('CMS registry', () => {
  it('composes a branded application without optional modules', () => {
    const registry = getCmsRegistry();
    expect(registry.engineVersion).toBe(CMS_ENGINE_VERSION);
    expect(registry.modules.map((module) => module.id)).toEqual([
      'core',
      'northstar'
    ]);
    expect(registry.getContentType('page')?.moduleId).toBe('core');
    expect(registry.hasModule('news')).toBe(false);
    expect(registry.hasModule('people')).toBe(false);
    expect(registry.hasModule('contact')).toBe(false);
    expect(registry.getBlockByKind('feature-grid')?.moduleId).toBe('northstar');
    expect(registry.getBlock('core.block.figure')).toMatchObject({
      localizedFields: [
        'alt',
        'caption',
        'captionsSrc',
        'captionsLocale',
        'captionsLabel'
      ],
      adapters: {
        renderer: 'rich-text.figure',
        editor: 'rich-text.figure'
      }
    });
    expect(
      registry.getEditableSurface('northstar.feature-cards')?.moduleId
    ).toBe('northstar');
    expect(
      registry
        .getEditableSurfacesFor('page', 'feature-overview')
        .map((surface) => surface.id)
    ).toContain('northstar.feature-cards');
    expect(registry.getOperation('page.publish')?.kind).toBe('command');
    expect(registry.getMediaDerivative('media.responsive')?.widths).toContain(
      1200
    );
    expect(Object.isFrozen(registry)).toBe(true);
    expect(Object.isFrozen(registry.modules)).toBe(true);
    expect(Object.isFrozen(registry.getModule('news'))).toBe(true);
    expect(Object.isFrozen(registry.messageNamespaces)).toBe(true);
    expect(Object.isFrozen(registry.mediaDerivatives)).toBe(true);
    expect(
      Object.isFrozen(registry.getBlock('core.block.figure')?.mediaRoles)
    ).toBe(true);
    expect(Object.isFrozen(registry.editableSurfaces)).toBe(true);
    expect(
      Object.isFrozen(
        registry.getEditableSurface('northstar.feature-cards')?.fields
      )
    ).toBe(true);
    expect(() => validateRuntimeConfiguration()).not.toThrow();
  });

  it('allows the engine registry to run without optional modules', () => {
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [coreCmsModule]
    });
    expect(registry.hasModule('core')).toBe(true);
    expect(registry.hasModule('news')).toBe(false);
    expect(registry.getContentType('article')).toBeUndefined();
    expect(registeredMessageKeys(registry)).not.toContain('readArticle');
    expect(registry.getPageEditorProfile('page', 'standard')).toEqual(
      defaultPageEditorProfile
    );
  });

  it('resolves and freezes module-owned locale-message defaults', () => {
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [
        moduleDefinition('example', {
          messageNamespaces: [
            {
              id: 'example.ui',
              moduleId: 'example',
              keys: ['exampleLabel'],
              defaultMessages: {
                en: { exampleLabel: 'Example' },
                pl: { exampleLabel: 'Przykład' }
              }
            }
          ]
        })
      ]
    });

    expect(registeredMessageDefaults(registry, 'pl')).toEqual({
      exampleLabel: 'Przykład'
    });
    expect(registeredMessageDefaults(registry, 'fr')).toEqual({
      exampleLabel: 'Example'
    });
    const namespace = registry.getMessageNamespace('example.ui')!;
    expect(Object.isFrozen(namespace.defaultMessages)).toBe(true);
    expect(Object.isFrozen(namespace.defaultMessages?.en)).toBe(true);
  });

  it('resolves page-kind editor applicability without changing regular-page defaults', () => {
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [
        coreCmsModule,
        moduleDefinition('example', {
          pageEditorProfiles: [
            {
              id: 'example.fixed-layout',
              moduleId: 'example',
              label: 'Fixed product page',
              description:
                'A code-owned layout whose copy is stored in structured content.',
              appliesTo: {
                contentTypeId: 'page',
                pageKinds: ['product-overview']
              },
              fields: {
                body: false,
                hero: { admin: true, frontend: false }
              },
              agentGuidance:
                'Do not write bodyHtml because this layout does not render it.'
            }
          ]
        })
      ]
    });

    const fixed = registry.getPageEditorProfile('page', 'product-overview');
    expect(pageEditorFieldEnabled(fixed, 'body', 'admin')).toBe(false);
    expect(pageEditorFieldEnabled(fixed, 'hero', 'admin')).toBe(true);
    expect(pageEditorFieldEnabled(fixed, 'hero', 'frontend')).toBe(false);
    expect(pageEditorFieldEnabled(fixed, 'seo', 'frontend')).toBe(true);
    expect(pageEditorFieldEnabled(fixed, 'eyebrow', 'frontend')).toBe(true);
    expect(registry.getPageEditorProfile('page', 'standard')).toEqual(
      defaultPageEditorProfile
    );
    expect(Object.isFrozen(fixed.fields)).toBe(true);
  });

  it('rejects overlapping or orphaned page-editor profiles', () => {
    const profile = {
      id: 'first.fixed',
      moduleId: 'first',
      label: 'Fixed',
      description: 'Fixed layout.',
      appliesTo: {
        contentTypeId: 'page',
        pageKinds: ['fixed']
      },
      fields: { body: false },
      agentGuidance: 'Use structured content.'
    } as const;

    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          coreCmsModule,
          moduleDefinition('first', {
            pageEditorProfiles: [profile]
          }),
          moduleDefinition('second', {
            pageEditorProfiles: [
              {
                ...profile,
                id: 'second.fixed',
                moduleId: 'second'
              }
            ]
          })
        ]
      })
    ).toThrow('More than one page-editor profile targets');

    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleDefinition('first', {
            pageEditorProfiles: [
              {
                ...profile,
                appliesTo: {
                  contentTypeId: 'missing',
                  pageKinds: ['fixed']
                }
              }
            ]
          })
        ]
      })
    ).toThrow('references missing content type "missing"');
  });

  it('rejects duplicate module, operation, and content-type IDs', () => {
    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [moduleDefinition('example'), moduleDefinition('example')]
      })
    ).toThrow('Duplicate CMS module ID "example"');

    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleDefinition('first', {
            operations: [
              {
                id: 'shared.read',
                moduleId: 'first',
                kind: 'query',
                description: 'Read.',
                policy: staffReadPolicy
              }
            ]
          }),
          moduleDefinition('second', {
            operations: [
              {
                id: 'shared.read',
                moduleId: 'second',
                kind: 'query',
                description: 'Read.',
                policy: staffReadPolicy
              }
            ]
          })
        ]
      })
    ).toThrow('Duplicate operation ID "shared.read"');

    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleDefinition('first', {
            contentTypes: [
              {
                id: 'shared',
                moduleId: 'first',
                label: 'Shared',
                localized: true
              }
            ]
          }),
          moduleDefinition('second', {
            contentTypes: [
              {
                id: 'shared',
                moduleId: 'second',
                label: 'Shared',
                localized: true
              }
            ]
          })
        ]
      })
    ).toThrow('Duplicate content type ID "shared"');

    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleDefinition('first', {
            messageNamespaces: [
              { id: 'first.ui', moduleId: 'first', keys: ['sharedMessage'] }
            ]
          }),
          moduleDefinition('second', {
            messageNamespaces: [
              { id: 'second.ui', moduleId: 'second', keys: ['sharedMessage'] }
            ]
          })
        ]
      })
    ).toThrow('Duplicate registered message key "sharedMessage"');
  });

  it('validates and freezes explicit operation audience policy', () => {
    const guestQuery = {
      id: 'example.guest-read',
      moduleId: 'example',
      kind: 'query',
      description: 'Read a guest resource.',
      policy: {
        audiences: ['guest'],
        scopes: [],
        guestEntitlements: ['reservation:read'],
        sideEffect: 'none',
        idempotency: 'none',
        optimisticLock: false,
        dataClassification: 'restricted',
        automation: 'automatic'
      }
    } as const;
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [
        moduleDefinition('example', {
          operations: [guestQuery]
        })
      ]
    });
    const policy = registry.getOperation(guestQuery.id)?.policy;
    expect(policy?.audiences).toEqual(['guest']);
    expect(policy?.guestEntitlements).toEqual(['reservation:read']);
    expect(Object.isFrozen(policy?.audiences)).toBe(true);
    expect(Object.isFrozen(policy?.guestEntitlements)).toBe(true);

    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleDefinition('example', {
            operations: [
              {
                ...guestQuery,
                policy: {
                  ...guestQuery.policy,
                  guestEntitlements: []
                }
              }
            ]
          })
        ]
      })
    ).toThrow('must declare at least one guest entitlement');

    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleDefinition('example', {
            operations: [
              {
                ...guestQuery,
                policy: {
                  ...guestQuery.policy,
                  audiences: ['staff']
                }
              }
            ]
          })
        ]
      })
    ).toThrow('must declare a role for staff or API audiences');

    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleDefinition('example', {
            operations: [
              {
                ...guestQuery,
                policy: {
                  ...guestQuery.policy,
                  role: 'admin'
                }
              }
            ]
          })
        ]
      })
    ).toThrow('declares a role without a staff or API audience');

    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleDefinition('example', {
            operations: [
              {
                ...guestQuery,
                policy: {
                  ...guestQuery.policy,
                  scopes: ['content:read']
                }
              }
            ]
          })
        ]
      })
    ).toThrow('declares API scopes without the API audience');

    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleDefinition('example', {
            operations: [
              {
                ...guestQuery,
                adapters: {
                  rest: {
                    method: 'GET',
                    path: '/api/v1/guest-example',
                    operationId: 'readGuestExample'
                  }
                }
              }
            ]
          })
        ]
      })
    ).toThrow('requires the API audience');

    const legacyOperation = {
      id: 'example.legacy-read',
      moduleId: 'example',
      kind: 'query',
      description: 'An operation from before explicit audiences.',
      policy: {
        role: 'editor',
        scopes: ['content:read'],
        sideEffect: 'none',
        idempotency: 'none',
        optimisticLock: false
      }
    } as unknown as OperationDefinition;
    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleDefinition('example', {
            operations: [legacyOperation]
          })
        ]
      })
    ).toThrow('must declare at least one audience');
  });

  it('models and validates immediate-live operation side effects', () => {
    const immediateCommand = {
      id: 'example.private-update',
      moduleId: 'example',
      kind: 'command',
      description: 'Update private operational state immediately.',
      policy: {
        audiences: ['staff'],
        role: 'admin',
        scopes: [],
        sideEffect: 'immediate-live',
        idempotency: 'required',
        optimisticLock: true,
        dataClassification: 'personal',
        automation: 'human-only',
        automationReason:
          'Private personal-data changes require a staff decision.',
        audit: {
          action: 'example.private.update',
          entityType: 'example_private'
        }
      },
      adapters: { ui: { actions: ['admin.example.private.update'] } }
    } as const;
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [moduleDefinition('example', { operations: [immediateCommand] })]
    });
    expect(registry.getOperation(immediateCommand.id)?.policy?.sideEffect).toBe(
      'immediate-live'
    );

    const invalid = {
      ...immediateCommand,
      policy: {
        ...immediateCommand.policy,
        sideEffect: 'quietly-mutate-everything'
      }
    } as unknown as OperationDefinition;
    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [moduleDefinition('example', { operations: [invalid] })]
      })
    ).toThrow('must declare a valid side-effect classification');
  });

  it('requires a policy and a reason for each transport an operation leaves out', () => {
    const staffQuery = {
      id: 'example.read',
      moduleId: 'example',
      kind: 'query',
      description: 'Read example state.',
      policy: {
        audiences: ['staff', 'api'],
        role: 'editor',
        scopes: ['content:read'],
        sideEffect: 'none',
        idempotency: 'none',
        optimisticLock: false,
        dataClassification: 'internal',
        automation: 'automatic'
      },
      adapters: {
        mcp: { name: 'read_example', title: 'Read example' },
        omitted: { rest: 'Example clients read through MCP only.' }
      }
    } as const satisfies OperationDefinition;
    const build = (operation: unknown) =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleDefinition('example', {
            operations: [operation as OperationDefinition]
          })
        ]
      });

    const registry = build(staffQuery);
    expect(registry.getOperation(staffQuery.id)?.adapters?.omitted).toEqual({
      rest: 'Example clients read through MCP only.'
    });
    expect(
      Object.isFrozen(registry.getOperation(staffQuery.id)?.adapters?.omitted)
    ).toBe(true);

    // A reason supplied by a getter survives freezing, so validation and the
    // gap finder read the same value.
    class InheritedReason {
      get rest() {
        return 'Example clients read through MCP only.';
      }
    }
    const inherited = build({
      ...staffQuery,
      adapters: { ...staffQuery.adapters, omitted: new InheritedReason() }
    });
    expect(inherited.getOperation(staffQuery.id)?.adapters?.omitted).toEqual({
      rest: 'Example clients read through MCP only.'
    });
    expect(
      findOperationTransportGaps(
        inherited.modules.flatMap((module) => module.operations ?? [])
      )
    ).toEqual([]);

    const { policy: _policy, ...withoutPolicy } = staffQuery;
    expect(() => build(withoutPolicy)).toThrow(
      'must declare an execution policy'
    );
    expect(() =>
      build({
        ...staffQuery,
        adapters: { ...staffQuery.adapters, omitted: { rest: '  ' } }
      })
    ).toThrow('declares an empty reason for omitting REST');
    expect(() =>
      build({
        ...staffQuery,
        adapters: {
          ...staffQuery.adapters,
          omitted: { mcp: 'Not for agents.' }
        }
      })
    ).toThrow('declares a MCP adapter and a reason for omitting it');
    for (const omitted of [null, 'REST is not offered.', ['rest']]) {
      expect(() =>
        build({
          ...staffQuery,
          adapters: { mcp: staffQuery.adapters.mcp, omitted }
        })
      ).toThrow('must declare omitted transports as an object of reasons');
    }

    const humanOnly = {
      ...staffQuery,
      policy: {
        ...staffQuery.policy,
        audiences: ['staff'],
        scopes: [],
        automation: 'human-only',
        automationReason: 'A person reviews every example.'
      },
      adapters: {
        ui: { actions: ['admin.example.read'] },
        omitted: { rest: 'A person reviews every example.' }
      }
    };
    expect(() => build(humanOnly)).toThrow(
      'needs no reason for omitting REST: its policy already rules it out'
    );
  });

  it('finds each transport an operation neither offers nor explains', () => {
    const policy = {
      audiences: ['staff', 'api'],
      role: 'editor',
      scopes: ['content:read'],
      sideEffect: 'none',
      idempotency: 'none',
      optimisticLock: false,
      dataClassification: 'internal',
      automation: 'automatic'
    } as const;
    const operations: OperationDefinition[] = [
      {
        id: 'example.both',
        moduleId: 'example',
        kind: 'query',
        description: 'Offers both transports.',
        policy,
        adapters: {
          rest: {
            method: 'GET',
            path: '/api/v1/example',
            operationId: 'readExample'
          },
          mcp: { name: 'read_example', title: 'Read example' }
        }
      },
      {
        id: 'example.explained',
        moduleId: 'example',
        kind: 'query',
        description: 'Explains the transport it leaves out.',
        policy,
        adapters: {
          mcp: { name: 'list_example', title: 'List example' },
          omitted: { rest: 'Listed through MCP only.' }
        }
      },
      {
        id: 'example.blank',
        moduleId: 'example',
        kind: 'query',
        description: 'Gives a blank reason, which explains nothing.',
        policy,
        adapters: {
          mcp: { name: 'blank_example', title: 'Blank example' },
          omitted: { rest: '  ' }
        }
      },
      {
        id: 'example.silent',
        moduleId: 'example',
        kind: 'query',
        description: 'Offers neither and says nothing.',
        policy,
        adapters: { ui: { actions: ['admin.example.silent'] } }
      },
      {
        id: 'example.person',
        moduleId: 'example',
        kind: 'query',
        description: 'A person decides.',
        policy: {
          ...policy,
          audiences: ['staff'],
          scopes: [],
          automation: 'human-only',
          automationReason: 'A person decides.'
        },
        adapters: { ui: { actions: ['admin.example.person'] } }
      }
    ];

    expect(findOperationTransportGaps(operations)).toEqual([
      { operationId: 'example.blank', moduleId: 'example', transport: 'rest' },
      { operationId: 'example.silent', moduleId: 'example', transport: 'rest' },
      { operationId: 'example.silent', moduleId: 'example', transport: 'mcp' }
    ]);
  });

  it('rejects incomplete or unregistered default messages', () => {
    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleDefinition('example', {
            messageNamespaces: [
              {
                id: 'example.ui',
                moduleId: 'example',
                keys: ['exampleLabel'],
                defaultMessages: { en: { exampleLabel: '' } }
              }
            ]
          })
        ]
      })
    ).toThrow('must define non-empty key "exampleLabel"');

    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleDefinition('example', {
            messageNamespaces: [
              {
                id: 'example.ui',
                moduleId: 'example',
                keys: ['exampleLabel'],
                defaultMessages: {
                  en: {
                    exampleLabel: 'Example',
                    unregistered: 'Not allowed'
                  }
                }
              }
            ]
          })
        ]
      })
    ).toThrow('is not registered by that namespace');
  });

  it('rejects missing and version-incompatible dependencies', () => {
    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleDefinition('feature', {
            dependencies: [{ id: 'missing', version: '^1.0.0' }]
          })
        ]
      })
    ).toThrow('requires missing module "missing"');

    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleDefinition('core'),
          moduleDefinition('feature', {
            dependencies: [{ id: 'core', version: '^2.0.0' }]
          })
        ]
      })
    ).toThrow('requires "core" ^2.0.0, but 1.0.0 is registered');

    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [moduleDefinition('future', { engineVersion: '^1.0.0' })]
      })
    ).toThrow('requires CMS engine ^1.0.0');
  });

  it('rejects duplicate surfaces and missing surface content types', () => {
    const fixture = northstarSiteModule.editableSurfaces[0];
    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          coreCmsModule,
          moduleDefinition('first', {
            editableSurfaces: [
              {
                ...fixture,
                moduleId: 'first'
              }
            ]
          }),
          moduleDefinition('second', {
            editableSurfaces: [
              {
                ...fixture,
                moduleId: 'second'
              }
            ]
          })
        ]
      })
    ).toThrow('Duplicate editable surface ID');

    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleDefinition('first', {
            editableSurfaces: [
              {
                ...fixture,
                moduleId: 'first',
                appliesTo: {
                  contentTypeId: 'missing'
                }
              }
            ]
          })
        ]
      })
    ).toThrow('references missing content type "missing"');
  });

  it('rejects dependency cycles', () => {
    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleDefinition('first', {
            dependencies: [{ id: 'second', version: '^1.0.0' }]
          }),
          moduleDefinition('second', {
            dependencies: [{ id: 'first', version: '^1.0.0' }]
          })
        ]
      })
    ).toThrow('dependency cycle');
  });
});
