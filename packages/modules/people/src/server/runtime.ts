import { eq } from 'drizzle-orm';
import type {
  ApplicationModuleRuntime,
  ModuleLocaleReadinessContribution,
  ModuleMediaUsage
} from '@carlinacms/core/application-runtime';
import { splitAtManagedBlock } from '@carlinacms/sveltekit/content/dynamic-blocks';
import {
  peopleDirectoryBlock,
  peopleDirectoryBlockDescriptor,
  peopleDirectoryBlockLabel
} from '../blocks';
import { withPeopleLocaleMessages } from '../messages';
import { db } from '@carlinacms/sveltekit/server/db';
import { teamMembers } from './db-schema';
import { publicPeopleQuery, type PublicPeopleQuery } from './public';
import { peopleRecordStore } from './service';

export function createPeopleApplicationRuntime(
  query: PublicPeopleQuery = publicPeopleQuery
): ApplicationModuleRuntime {
  return {
    moduleId: 'people',

    async decoratePublicLayout(state) {
      return {
        ...state,
        messages: withPeopleLocaleMessages(state.messages, state.locale)
      };
    },

    async resolvePageData({ page, editMode, primaryLocale }) {
      if (!splitAtManagedBlock(page.bodyHtml, peopleDirectoryBlock.kind)) {
        return undefined;
      }
      const members = await query.list(page.locale, {
        includeDrafts: editMode
      });
      const sourceMembers =
        editMode && primaryLocale && page.locale !== primaryLocale
          ? await query.list(primaryLocale, { includeDrafts: true })
          : [];
      return {
        managedBlock: peopleDirectoryBlockDescriptor(
          peopleDirectoryBlockLabel(page.locale)
        ),
        members,
        sourceMembers
      };
    },

    async adminNavigation() {
      return [
        {
          id: 'people.admin.navigation',
          moduleId: 'people',
          label: 'Team',
          labels: { pl: 'Zespół', de: 'Team' },
          href: '/admin/team',
          icon: 'users',
          role: 'editor' as const
        }
      ];
    },

    async mediaUsages(mediaId): Promise<ModuleMediaUsage[]> {
      if (!db) return [];
      const records = await db
        .select({
          id: teamMembers.id
        })
        .from(teamMembers)
        .where(eq(teamMembers.portraitMediaId, mediaId));
      return records.map((record) => ({
        moduleId: 'people',
        providerId: 'people.media.usage',
        ownerType: 'team_member',
        ownerId: record.id,
        field: 'portrait'
      }));
    },

    async localeReadiness(
      locale,
      primaryLocale
    ): Promise<ModuleLocaleReadinessContribution> {
      if (!db) {
        return {
          moduleId: 'people',
          coverageKey: 'teamMembers',
          coverage: {
            available: 0,
            expected: 0,
            missingTranslationGroupIds: []
          }
        };
      }
      const coverage = await peopleRecordStore.localeReadiness(
        primaryLocale,
        locale
      );
      const missingCount = coverage.missingTranslationGroupIds.length;
      return {
        moduleId: 'people',
        coverageKey: 'teamMembers',
        coverage,
        warnings: missingCount
          ? [
              `${missingCount} team translation${missingCount === 1 ? ' is' : 's are'} not published yet.`
            ]
          : []
      };
    },

    async localeHasContent(locale) {
      if (!db) return false;
      const [record] = await db
        .select({ id: teamMembers.id })
        .from(teamMembers)
        .where(eq(teamMembers.locale, locale))
        .limit(1);
      return Boolean(record);
    },

    async listPublicRecords(locale, options) {
      return query.list(locale, options);
    }
  };
}

export const peopleApplicationRuntime = createPeopleApplicationRuntime();
