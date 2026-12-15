import { describe, expect, it, vi } from 'vitest';
import {
  resolveCrmAssociationCatalog,
  resolveCrmLocalizedLabel,
  validateCrmAssociationCatalog,
  type CrmAssociationCatalog,
  type CrmAssociationRepository
} from '@carlinacms/module-crm/server/association-contracts';
import { createCrmAdminService } from '@carlinacms/module-crm/server/admin-service';
import {
  crmSubmittedRelationshipsFromForm,
  crmSubmittedTagsFromForm
} from '@carlinacms/module-crm/server/admin';

const catalog = {
  defaultLocale: 'en',
  fallbackLocale: 'pl',
  tags: [
    {
      key: 'vip',
      labels: { en: 'VIP', pl: 'Ważny' },
      fallbackLabel: 'VIP',
      color: '#123456'
    },
    {
      key: 'newsletter',
      labels: { en: 'Newsletter' },
      fallbackLabel: 'Newsletter'
    }
  ],
  relationshipTypes: [
    {
      key: 'employer',
      sourceLabels: { en: 'Employer', pl: 'Pracodawca' },
      targetLabels: { en: 'Employee', pl: 'Pracownik' },
      fallbackSourceLabel: 'Employer',
      fallbackTargetLabel: 'Employee',
      sourceKinds: ['organization'] as const,
      targetKinds: ['person'] as const
    }
  ]
} as const;

const actor = {
  userId: 'admin-1',
  ipAddress: '127.0.0.1',
  surface: 'admin' as const
};

function service(repository: Record<string, unknown>) {
  return createCrmAdminService({
    database: {} as never,
    lookupProtector: {
      protect: async () => ({ currentKey: 'key', activeKeys: ['key'] })
    },
    associationCatalog: catalog,
    associationRepository: repository as never,
    idFactory: { next: () => 'association-id-1' },
    auditCorrelationIdFactory: { next: () => 'association-correlation-1' },
    clock: { now: () => new Date('2026-08-22T12:00:00.000Z') }
  });
}

describe('CRM association catalogue and admin contract', () => {
  it('validates stable keys and resolves locale then fallback labels', () => {
    const resolved = resolveCrmAssociationCatalog(() => catalog);
    expect(resolved).toEqual(catalog);
    expect(resolved).not.toBe(catalog);
    expect(Object.isFrozen(resolved)).toBe(true);
    expect(Object.isFrozen(resolved.tags[0]?.labels)).toBe(true);
    expect(
      resolveCrmLocalizedLabel(catalog.tags[0].labels, 'VIP', 'pl', 'en')
    ).toBe('Ważny');
    expect(
      resolveCrmLocalizedLabel(catalog.tags[0].labels, 'VIP', 'de', 'pl')
    ).toBe('Ważny');
    expect(
      resolveCrmLocalizedLabel({ en: 'English' }, 'Fallback', 'de', 'pl')
    ).toBe('Fallback');
    expect(() =>
      validateCrmAssociationCatalog({
        ...catalog,
        tags: [{ ...catalog.tags[0], key: 'Bad Key' }]
      })
    ).toThrow();
    expect(() =>
      validateCrmAssociationCatalog({
        ...catalog,
        relationshipTypes: [
          { ...catalog.relationshipTypes[0], key: 'bad.type' }
        ]
      })
    ).toThrow();
  });

  it('localizes association reads through the installation catalog', async () => {
    const read = vi.fn(async (_partyId: string, locale: string) => ({
      version: 2,
      tags: [{ key: 'vip', label: locale === 'pl' ? 'Ważny' : 'VIP' }],
      outgoing: [],
      incoming: [],
      tagOptions: [],
      relationshipTypeOptions: []
    }));
    const result = await service({
      read,
      replaceTags: vi.fn(),
      replaceRelationships: vi.fn()
    }).readAssociations({ partyId: 'party-1' }, actor);
    expect(result).toMatchObject({ ok: true, data: { version: 2 } });
    expect(read).toHaveBeenCalledWith('party-1', 'en', catalog);
  });

  it('keeps existing CRM administration compatible without an association catalogue', async () => {
    const read = vi.fn(
      async (
        _partyId: string,
        _locale: string,
        resolvedCatalog: CrmAssociationCatalog
      ) => ({
        version: 1,
        tags: [],
        outgoing: [],
        incoming: [],
        tagOptions: resolvedCatalog.tags,
        relationshipTypeOptions: resolvedCatalog.relationshipTypes
      })
    );
    const implementation = createCrmAdminService({
      database: {} as never,
      lookupProtector: {
        protect: async () => ({ currentKey: 'key', activeKeys: ['key'] })
      },
      associationRepository: {
        read,
        replaceTags: vi.fn(),
        replaceRelationships: vi.fn()
      } as never
    });
    await expect(
      implementation.readAssociations({ partyId: 'party-1' }, actor)
    ).resolves.toMatchObject({
      ok: true,
      data: { tagOptions: [], relationshipTypeOptions: [] }
    });
    expect(read).toHaveBeenCalledWith(
      'party-1',
      'en',
      expect.objectContaining({
        tags: [],
        relationshipTypes: []
      })
    );
    await expect(
      implementation.replaceTags(
        { partyId: 'party-1', lockVersion: 1, tagKeys: [] },
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 503 });
  });

  it('rejects duplicate/self/unknown association input before persistence', async () => {
    const replaceTags = vi.fn();
    const replaceRelationships = vi.fn();
    const implementation = service({
      read: vi.fn(),
      replaceTags,
      replaceRelationships
    });
    await expect(
      implementation.replaceTags(
        { partyId: 'party-1', lockVersion: 1, tagKeys: ['vip', 'vip'] },
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 400 });
    await expect(
      implementation.replaceRelationships(
        {
          partyId: 'party-1',
          lockVersion: 1,
          relationships: [
            { targetPartyId: 'party-1', relationType: 'employer' }
          ]
        },
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 400 });
    await expect(
      implementation.replaceRelationships(
        {
          partyId: 'party-1',
          lockVersion: 1,
          relationships: [{ targetPartyId: 'party-2', relationType: 'unknown' }]
        },
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 400 });
    expect(replaceTags).not.toHaveBeenCalled();
    expect(replaceRelationships).not.toHaveBeenCalled();
  });

  it('maps unchanged, stale, and incompatible association outcomes', async () => {
    const replaceTags = vi.fn(
      async (request: { desiredTagKeys: readonly string[] }) => {
        expect(request.desiredTagKeys).toEqual(['vip']);
        return {
          outcome: 'unchanged' as const,
          version: 9,
          added: 0,
          removed: 0
        };
      }
    );
    const replaceRelationships = vi.fn<
      CrmAssociationRepository['replaceRelationships']
    >(async () => ({ outcome: 'conflict' }));
    const implementation = service({
      read: vi.fn(),
      replaceTags,
      replaceRelationships
    });
    await expect(
      implementation.replaceTags(
        { partyId: 'party-1', lockVersion: 1, tagKeys: ['vip'] },
        actor
      )
    ).resolves.toMatchObject({
      ok: true,
      data: { outcome: 'unchanged', version: 9 }
    });
    await expect(
      implementation.replaceRelationships(
        {
          partyId: 'party-1',
          lockVersion: 1,
          relationships: [
            { targetPartyId: 'party-2', relationType: 'employer' }
          ]
        },
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 409 });
    replaceRelationships.mockResolvedValue({ outcome: 'invalid' });
    await expect(
      implementation.replaceRelationships(
        {
          partyId: 'party-1',
          lockVersion: 1,
          relationships: [
            { targetPartyId: 'party-2', relationType: 'employer' }
          ]
        },
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 400 });
    replaceRelationships.mockResolvedValue({ outcome: 'configuration-drift' });
    await expect(
      implementation.replaceRelationships(
        {
          partyId: 'party-1',
          lockVersion: 1,
          relationships: [
            { targetPartyId: 'party-2', relationType: 'employer' }
          ]
        },
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 503 });
  });

  it('bounds no-JS association recovery values', () => {
    const tags = new FormData();
    tags.set('partyId', 'party-1');
    tags.set('lockVersion', '3');
    for (let index = 0; index < 100; index += 1)
      tags.append('tagKey', `tag-${index}`);
    const recoveredTags = crmSubmittedTagsFromForm(tags);
    expect(recoveredTags.tagKeys).toHaveLength(33);
    expect(recoveredTags.recoveryTruncated).toBe(true);

    const oversizedToken = new FormData();
    oversizedToken.set('partyId', 'party-1');
    oversizedToken.set('lockVersion', '3');
    oversizedToken.append('tagKey', '🌿'.repeat(100_000));
    const recoveredToken = crmSubmittedTagsFromForm(oversizedToken);
    expect(Array.from(recoveredToken.tagKeys[0] ?? '')).toHaveLength(65);
    expect(recoveredToken.recoveryTruncated).toBe(true);

    const relationships = new FormData();
    relationships.set('partyId', 'party-1');
    relationships.set('lockVersion', '3');
    relationships.append('relationshipTargetPartyId', 'party-2');
    relationships.append('relationshipType', 'employer');
    const recoveredRelationships =
      crmSubmittedRelationshipsFromForm(relationships);
    expect(recoveredRelationships.relationships).toEqual([
      { targetPartyId: 'party-2', relationType: 'employer' }
    ]);
  });
});
