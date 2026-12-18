import type { LocaleCode } from '@carlinacms/core/content-types';
import type { PersonRecord } from '../types';
import { db } from '@carlinacms/sveltekit/server/db';
import { memoizeRequest } from '@carlinacms/sveltekit/server/request-cache';
import { memoizeServer } from '@carlinacms/sveltekit/server/server-cache';
import { peopleRecordStore } from './service';

export interface PublicPeopleQueryOptions {
  includeDrafts?: boolean;
}

export interface PublicPeopleQuery {
  list(
    locale: LocaleCode,
    options?: PublicPeopleQueryOptions
  ): Promise<PersonRecord[]>;
}

export interface PublicPeopleQueryConfiguration {
  fallback?(
    locale: LocaleCode
  ): readonly PersonRecord[] | Promise<readonly PersonRecord[]>;
}

export function projectPublicPersonRecord(person: PersonRecord): PersonRecord {
  const {
    sourceMemberId: _sourceMemberId,
    creditPending: _creditPending,
    needsReview: _needsReview,
    translationStatus: _translationStatus,
    sourceContentHash: _sourceContentHash,
    sourceSnapshot: _sourceSnapshot,
    portraitMediaId: _portraitMediaId,
    lockVersion: _lockVersion,
    status: _status,
    ...publicPerson
  } = person;
  return publicPerson;
}

async function loadPeople(
  locale: LocaleCode,
  includeDrafts: boolean,
  fallback?: PublicPeopleQueryConfiguration['fallback']
): Promise<PersonRecord[]> {
  // A site-owned fallback stands in for the database, not for a locale or a
  // record: a configured database answers every locale, including an empty one.
  if (db) {
    const result = await peopleRecordStore.list(locale, { includeDrafts });
    return result.ok ? result.data : [];
  }
  const records = await fallback?.(locale);
  return [...(records ?? [])].sort((left, right) => left.order - right.order);
}

export function createPublicPeopleQuery(
  configuration: PublicPeopleQueryConfiguration = {}
): PublicPeopleQuery {
  return Object.freeze({
    list(locale: LocaleCode, options: PublicPeopleQueryOptions = {}) {
      const includeDrafts = options.includeDrafts === true;
      const key = `people:${locale}:${includeDrafts ? 'drafts' : 'published'}`;
      return memoizeRequest(key, () =>
        includeDrafts
          ? loadPeople(locale, true, configuration.fallback)
          : memoizeServer(key, 15_000, async () =>
              (await loadPeople(locale, false, configuration.fallback)).map(
                projectPublicPersonRecord
              )
            )
      );
    }
  });
}

export const publicPeopleQuery = createPublicPeopleQuery();
