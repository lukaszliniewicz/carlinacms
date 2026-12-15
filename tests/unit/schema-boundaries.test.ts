import { describe, expect, it } from 'vitest';
import * as coreSchema from '@carlinacms/sveltekit/server/db/schema';
import * as referenceSchema from '../../apps/reference-site/src/lib/site/server/schema';
import {
  pagePublicationSchedules,
  pages,
  siteConfiguration,
  siteSettings
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  contentEntries,
  newsAuthorLocalizations,
  newsAuthors
} from '@carlinacms/module-news/server/db-schema';
import {
  documentationConfiguration,
  documentationEntries
} from '@carlinacms/module-documentation/server/db-schema';
import {
  teamMemberGroups,
  teamMemberPublications,
  teamMembers
} from '@carlinacms/module-people/server/db-schema';
import {
  crmAddresses,
  crmContactPoints,
  crmInteractions,
  crmParties,
  crmPartyAddresses,
  crmPartyNames,
  crmPartyRelationships,
  crmPartySources,
  crmPartyTags,
  crmTags
} from '@carlinacms/module-crm/server/db-schema';

describe('database schema ownership split', () => {
  it('keeps the engine compatibility schema core-only', () => {
    expect(coreSchema.pages).toBe(pages);
    expect(coreSchema.pagePublicationSchedules).toBe(pagePublicationSchedules);
    expect(coreSchema.siteConfiguration).toBe(siteConfiguration);
    expect(coreSchema.siteSettings).toBe(siteSettings);
    expect(coreSchema).not.toHaveProperty('contentEntries');
    expect(coreSchema).not.toHaveProperty('teamMembers');
    expect(coreSchema).not.toHaveProperty('documentationEntries');
    expect(coreSchema).not.toHaveProperty('galleryTiles');
    expect(coreSchema).not.toHaveProperty('crmParties');
  });

  it('keeps the core-only reference composition free of module tables', () => {
    expect(referenceSchema).not.toHaveProperty('contentEntries');
    expect(referenceSchema).not.toHaveProperty('teamMemberGroups');
    expect(referenceSchema).not.toHaveProperty('teamMembers');
    expect(referenceSchema).not.toHaveProperty('teamMemberPublications');
    expect(contentEntries).toBeDefined();
    expect(newsAuthors).toBeDefined();
    expect(newsAuthorLocalizations).toBeDefined();
    expect(documentationConfiguration).toBeDefined();
    expect(documentationEntries).toBeDefined();
    expect(teamMemberGroups).toBeDefined();
    expect(teamMembers).toBeDefined();
    expect(teamMemberPublications).toBeDefined();
    expect(crmParties).toBeDefined();
    expect(crmPartyNames).toBeDefined();
    expect(crmContactPoints).toBeDefined();
    expect(crmAddresses).toBeDefined();
    expect(crmPartyAddresses).toBeDefined();
    expect(crmPartyRelationships).toBeDefined();
    expect(crmTags).toBeDefined();
    expect(crmPartyTags).toBeDefined();
    expect(crmInteractions).toBeDefined();
    expect(crmPartySources).toBeDefined();
  });
});
