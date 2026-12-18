import { fail } from '@sveltejs/kit';
import type { PersonRecord } from '../types';
import type { PublicPeopleQuery } from './public';
import {
  getSiteConfiguration,
  getSiteLocales
} from '@carlinacms/sveltekit/server/locale';
import { requireEditor } from '@carlinacms/sveltekit/server/permissions';
import {
  operationContextFromEditor,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';

type PeopleEditorRecord = PersonRecord & {
  sortOrder: number;
  seedKey?: string | null;
};

function pairPeople(records: PeopleEditorRecord[]) {
  const pairs = new Map<
    string,
    {
      key: string;
      members: Record<string, PeopleEditorRecord>;
      sortOrder: number;
    }
  >();
  for (const person of records) {
    const key = String(
      person.translationGroupId || person.seedKey || person.id
    );
    const pair = pairs.get(key) ?? {
      key,
      members: {},
      sortOrder: person.sortOrder
    };
    pair.members[person.locale] = person;
    pair.sortOrder = Math.min(pair.sortOrder, person.sortOrder);
    pairs.set(key, pair);
  }
  return [...pairs.values()].sort(
    (left, right) =>
      left.sortOrder - right.sortOrder ||
      Object.values(left.members)[0]?.name.localeCompare(
        Object.values(right.members)[0]?.name ?? ''
      ) ||
      0
  );
}

export async function loadPeopleAdminData(query: PublicPeopleQuery, url: URL) {
  const [locales, configuration] = await Promise.all([
    getSiteLocales({ includeDrafts: true }),
    getSiteConfiguration()
  ]);
  const targetLocales = locales.filter(
    (locale) => locale.code !== configuration.primaryLocale
  );
  const targetLocale =
    targetLocales.find(
      (locale) => locale.code === url.searchParams.get('target')
    )?.code ?? targetLocales[0]?.code;
  const records = (
    await Promise.all(
      locales.map((locale) => query.list(locale.code, { includeDrafts: true }))
    )
  ).flat();

  return {
    pairs: pairPeople(
      records.map((person) => ({
        ...person,
        sortOrder: person.order
      }))
    ),
    locales,
    targetLocales,
    targetLocale,
    primaryLocale: configuration.primaryLocale,
    translationReviewPolicy: configuration.translationReviewPolicy
  };
}

function resultFailure(result: {
  status: number;
  message: string;
  details?: Record<string, unknown>;
}) {
  return fail(result.status, {
    success: false,
    message: result.message,
    details: result.details
  });
}

export function createPeopleAdminActions(registry: ServerOperationRegistry) {
  return {
    save: async ({ locals, request, getClientAddress }: any) => {
      const access = requireEditor(locals);
      const data = await request.formData();
      const intent = data.get('intent') === 'publish' ? 'publish' : 'save';
      const operationId =
        intent === 'publish' ? 'people.publish' : 'people.update';
      const result: any = await registry.invoke(
        operationId,
        {
          id: String(data.get('id') ?? ''),
          input: {
            lockVersion: Number(data.get('lockVersion')),
            name: data.get('name'),
            summary: data.get('summary'),
            biographyHtml: data.get('biographyHtml'),
            portraitAlt: data.get('portraitAlt'),
            needsReview: data.has('needsReview'),
            markTranslationReviewed: data.has('markTranslationReviewed'),
            reviewDecision:
              data.get('reviewDecision') === 'publish_anyway'
                ? 'publish_anyway'
                : undefined
          }
        },
        operationContextFromEditor(access, getClientAddress())
      );
      if (!result.ok) return resultFailure(result);
      return {
        success: true,
        message:
          intent === 'publish'
            ? `${result.data.name} (${result.data.locale.toUpperCase()}) published.`
            : `${result.data.name} (${result.data.locale.toUpperCase()}) saved as a draft.`
      };
    },

    createTranslation: async ({ locals, request, getClientAddress }: any) => {
      const access = requireEditor(locals);
      const data = await request.formData();
      const result: any = await registry.invoke(
        'people.translate',
        {
          sourceId: String(data.get('sourceId') ?? ''),
          input: {
            locale: String(data.get('targetLocale') ?? ''),
            sourceLockVersion: Number(data.get('sourceLockVersion'))
          }
        },
        operationContextFromEditor(access, getClientAddress())
      );
      if (!result.ok) return resultFailure(result);
      return {
        success: true,
        message: `${result.data.member.locale.toUpperCase()} team draft created beside its source.`
      };
    }
  };
}
