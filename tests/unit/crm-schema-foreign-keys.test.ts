import { getTableName } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/mysql-core';
import { describe, expect, it } from 'vitest';
import {
  crmAddresses,
  crmContactPoints,
  crmInteractions,
  crmParties,
  crmPartyAddresses,
  crmPartyMergeRedirects,
  crmPartyMergeReviews,
  crmPartyNames,
  crmPartyPrivacyActionBlockers,
  crmPartyPrivacyActionFields,
  crmPartyPrivacyActions,
  crmPartyPrivacyOperationReviews,
  crmPartyRelationships,
  crmPartySources,
  crmPartyTags,
  crmPartyLegalHoldState,
  crmTags
} from '@carlinacms/module-crm/server/db-schema';

const expectedForeignKeys = {
  crm_contact_points_party_fk: [
    'crm_contact_points',
    'party_id',
    'crm_parties',
    'id',
    'cascade',
    'restrict'
  ],
  crm_interactions_locale_fk: [
    'crm_interactions',
    'locale',
    'site_locales',
    'code',
    'set null',
    'restrict'
  ],
  crm_interactions_origin_party_fk: [
    'crm_interactions',
    'origin_party_id',
    'crm_parties',
    'id',
    'restrict',
    'restrict'
  ],
  crm_interactions_party_fk: [
    'crm_interactions',
    'party_id',
    'crm_parties',
    'id',
    'cascade',
    'restrict'
  ],
  crm_legal_hold_party_fk: [
    'crm_party_legal_hold_state',
    'party_id',
    'crm_parties',
    'id',
    'restrict',
    'restrict'
  ],
  crm_parties_locale_fk: [
    'crm_parties',
    'preferred_locale',
    'site_locales',
    'code',
    'set null',
    'restrict'
  ],
  crm_party_addresses_address_fk: [
    'crm_party_addresses',
    'address_id',
    'crm_addresses',
    'id',
    'cascade',
    'restrict'
  ],
  crm_party_addresses_party_fk: [
    'crm_party_addresses',
    'party_id',
    'crm_parties',
    'id',
    'cascade',
    'restrict'
  ],
  crm_party_merge_redirects_loser_fk: [
    'crm_party_merge_redirects',
    'loser_party_id',
    'crm_parties',
    'id',
    'restrict',
    'restrict'
  ],
  crm_party_merge_redirects_survivor_fk: [
    'crm_party_merge_redirects',
    'survivor_party_id',
    'crm_parties',
    'id',
    'restrict',
    'restrict'
  ],
  crm_party_merge_reviews_loser_fk: [
    'crm_party_merge_reviews',
    'loser_party_id',
    'crm_parties',
    'id',
    'restrict',
    'restrict'
  ],
  crm_party_merge_reviews_survivor_fk: [
    'crm_party_merge_reviews',
    'survivor_party_id',
    'crm_parties',
    'id',
    'restrict',
    'restrict'
  ],
  crm_party_names_locale_fk: [
    'crm_party_names',
    'locale',
    'site_locales',
    'code',
    'set null',
    'restrict'
  ],
  crm_party_names_party_fk: [
    'crm_party_names',
    'party_id',
    'crm_parties',
    'id',
    'cascade',
    'restrict'
  ],
  crm_party_privacy_action_blockers_action_fk: [
    'crm_party_privacy_action_blockers',
    'action_id',
    'crm_party_privacy_actions',
    'id',
    'restrict',
    'restrict'
  ],
  crm_party_privacy_action_fields_action_fk: [
    'crm_party_privacy_action_fields',
    'action_id',
    'crm_party_privacy_actions',
    'id',
    'restrict',
    'restrict'
  ],
  crm_party_privacy_actions_party_fk: [
    'crm_party_privacy_actions',
    'party_id',
    'crm_parties',
    'id',
    'restrict',
    'restrict'
  ],
  crm_party_privacy_operation_reviews_party_fk: [
    'crm_party_privacy_operation_reviews',
    'party_id',
    'crm_parties',
    'id',
    'restrict',
    'restrict'
  ],
  crm_party_sources_party_fk: [
    'crm_party_sources',
    'party_id',
    'crm_parties',
    'id',
    'cascade',
    'restrict'
  ],
  crm_party_tags_party_fk: [
    'crm_party_tags',
    'party_id',
    'crm_parties',
    'id',
    'cascade',
    'restrict'
  ],
  crm_party_tags_tag_fk: [
    'crm_party_tags',
    'tag_id',
    'crm_tags',
    'id',
    'cascade',
    'restrict'
  ],
  crm_relationship_source_fk: [
    'crm_party_relationships',
    'source_party_id',
    'crm_parties',
    'id',
    'cascade',
    'restrict'
  ],
  crm_relationship_target_fk: [
    'crm_party_relationships',
    'target_party_id',
    'crm_parties',
    'id',
    'cascade',
    'restrict'
  ]
} as const;

const crmTables = [
  crmParties,
  crmPartyNames,
  crmContactPoints,
  crmAddresses,
  crmPartyAddresses,
  crmPartyRelationships,
  crmTags,
  crmPartyTags,
  crmInteractions,
  crmPartyMergeRedirects,
  crmPartyMergeReviews,
  crmPartySources,
  crmPartyPrivacyActions,
  crmPartyPrivacyActionBlockers,
  crmPartyPrivacyActionFields,
  crmPartyLegalHoldState,
  crmPartyPrivacyOperationReviews
];

describe('CRM schema foreign-key contract', () => {
  it('uses the immutable migration names, endpoints, and actions', () => {
    const actual = Object.fromEntries(
      crmTables.flatMap((table) =>
        getTableConfig(table).foreignKeys.map((foreignKey) => {
          const reference = foreignKey.reference();
          return [
            foreignKey.getName(),
            [
              getTableName(table),
              ...reference.columns.map((column) => column.name),
              getTableName(reference.foreignTable),
              ...reference.foreignColumns.map((column) => column.name),
              foreignKey.onDelete,
              foreignKey.onUpdate
            ]
          ] as const;
        })
      )
    );

    expect(Object.keys(actual).sort()).toEqual(
      Object.keys(expectedForeignKeys).sort()
    );
    expect(actual).toEqual(expectedForeignKeys);
    expect(new Set(Object.keys(actual)).size).toBe(23);
    expect(
      Math.max(...Object.keys(actual).map((name) => name.length))
    ).toBeLessThanOrEqual(64);
  });
});
