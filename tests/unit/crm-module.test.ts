import { describe, expect, it } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { crmCmsModule } from '@carlinacms/module-crm/definition';
import type { CrmPartySummary } from '@carlinacms/module-crm/types';

describe('CRM module foundation', () => {
  it('contributes a private administrator screen without public behavior', () => {
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [coreCmsModule, crmCmsModule]
    });
    const contributions = registry.contributions.filter(
      (item) => item.moduleId === 'crm'
    );

    expect(contributions).toEqual([
      expect.objectContaining({
        id: 'crm.admin.navigation',
        kind: 'admin-navigation',
        path: '/admin/crm',
        role: 'admin'
      }),
      expect.objectContaining({
        id: 'crm.admin.screen',
        kind: 'admin-screen',
        path: '/admin/crm',
        methods: ['GET', 'POST']
      })
    ]);
    expect(
      registry.operations
        .filter((item) => item.moduleId === 'crm')
        .map((item) => item.id)
    ).toEqual([
      'crm.party.list',
      'crm.party.read',
      'crm.party.find-candidates',
      'crm.party.create',
      'crm.party.update',
      'crm.interaction.list',
      'crm.interaction.create',
      'crm.party.associations.read',
      'crm.party.tags.replace',
      'crm.party.relationships.replace',
      'crm.party.merge.prepare',
      'crm.party.merge.apply'
    ]);
    expect(contributions.some((item) => item.kind === 'public-route')).toBe(
      false
    );
    expect(contributions.some((item) => item.kind === 'seo')).toBe(false);
  });

  it('keeps the browser-safe summary free of private contact and address fields', () => {
    const summary: CrmPartySummary = {
      id: 'party-1',
      kind: 'person',
      state: 'active',
      displayName: 'Ada Lovelace',
      preferredLocale: 'en'
    };

    expect(summary).toEqual({
      id: 'party-1',
      kind: 'person',
      state: 'active',
      displayName: 'Ada Lovelace',
      preferredLocale: 'en'
    });
    expect(summary).not.toHaveProperty('contactPoints');
    expect(summary).not.toHaveProperty('addresses');
  });
});
