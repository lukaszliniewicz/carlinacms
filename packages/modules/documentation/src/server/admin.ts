import { fail, redirect } from '@sveltejs/kit';
import {
  requireAdmin,
  requireEditor
} from '@carlinacms/sveltekit/server/permissions';
import {
  getSiteConfiguration,
  getSiteLocales
} from '@carlinacms/sveltekit/server/locale';
import {
  operationContextFromEditor,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import { buildDocumentationNavigation } from '../navigation';
import type { DocumentationTreeNode } from '../types';
import { getDocumentationConfiguration } from './configuration';
import { getDocumentationRecords } from './repository';

const flattenTree = (
  nodes: readonly DocumentationTreeNode[],
  depth = 0
): Array<DocumentationTreeNode & { depth: number }> =>
  nodes.flatMap((node) => [
    { ...node, depth },
    ...flattenTree(node.children, depth + 1)
  ]);

export async function loadDocumentationAdminData(
  options: {
    isAdmin?: boolean;
  } = {}
) {
  const [records, locales, site, configuration] = await Promise.all([
    getDocumentationRecords({ includeDrafts: true }),
    getSiteLocales({ includeDrafts: true }),
    getSiteConfiguration(),
    getDocumentationConfiguration()
  ]);
  const primaryRecords = records.filter(
    (record) => record.page.locale === site.primaryLocale
  );
  const navigation = buildDocumentationNavigation(
    primaryRecords,
    configuration.slug
  );
  const documentationHrefs = new Map<string, string>();
  for (const locale of locales) {
    const localizedNavigation = buildDocumentationNavigation(
      records.filter((record) => record.page.locale === locale.code),
      configuration.slug
    );
    for (const node of localizedNavigation.flat) {
      documentationHrefs.set(`${locale.code}:${node.pageGroupId}`, node.href);
    }
  }
  const variantsByGroup = new Map<string, Record<string, any>>();
  for (const record of records) {
    const variants = variantsByGroup.get(record.page.pageGroupId) ?? {};
    variants[record.page.locale] = {
      ...record.page,
      documentationHref: documentationHrefs.get(
        `${record.page.locale}:${record.page.pageGroupId}`
      )
    };
    variantsByGroup.set(record.page.pageGroupId, variants);
  }
  const validOutline = flattenTree(navigation.tree);
  const validIds = new Set(validOutline.map((node) => node.pageGroupId));
  const invalidOutline = navigation.flat
    .filter((node) => !validIds.has(node.pageGroupId))
    .map((node) => ({
      ...node,
      depth: 0,
      hierarchyIssue: navigation.cyclePageGroupIds.includes(node.pageGroupId)
        ? ('cycle' as const)
        : ('orphan' as const)
    }))
    .sort(
      (left, right) =>
        left.title.localeCompare(right.title, left.locale) ||
        left.pageGroupId.localeCompare(right.pageGroupId)
    );
  return {
    configuration,
    locales,
    primaryLocale: site.primaryLocale,
    isAdmin: options.isAdmin === true,
    outline: [
      ...validOutline.map((node) => ({
        ...node,
        hierarchyIssue: undefined,
        variants: variantsByGroup.get(node.pageGroupId) ?? {}
      })),
      ...invalidOutline.map((node) => ({
        ...node,
        variants: variantsByGroup.get(node.pageGroupId) ?? {}
      }))
    ],
    hierarchyHealth: {
      orphanPageGroupIds: navigation.orphanPageGroupIds,
      cyclePageGroupIds: navigation.cyclePageGroupIds
    }
  };
}

const resultFailure = (result: {
  status: number;
  message: string;
  details?: Record<string, unknown>;
}) =>
  fail(result.status, {
    success: false,
    message: result.message,
    details: result.details
  });

const formList = (value: FormDataEntryValue | null) =>
  String(value ?? '')
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean);

export function createDocumentationAdminActions(
  registry: ServerOperationRegistry
) {
  return {
    create: async ({ request, locals, getClientAddress }: any) => {
      const access = requireEditor(locals);
      const data = await request.formData();
      const input = {
        h1: String(data.get('h1') ?? ''),
        slug: String(data.get('slug') ?? ''),
        introduction: String(data.get('introduction') ?? ''),
        parentPageGroupId: String(data.get('parentPageGroupId') ?? '') || null,
        navigationHidden: data.has('navigationHidden'),
        audiences: data.getAll('audiences').map(String),
        minimumVersion: String(data.get('minimumVersion') ?? '') || null,
        relatedTools: formList(data.get('relatedTools'))
      };
      const result: any = await registry.invoke(
        'documentation.page.create',
        { input },
        operationContextFromEditor(access, getClientAddress())
      );
      if (!result.ok) return resultFailure(result);
      redirect(303, String(result.data.editUrl));
    },

    metadata: async ({ request, locals, getClientAddress }: any) => {
      const access = requireEditor(locals);
      const data = await request.formData();
      const pageGroupId = String(data.get('pageGroupId') ?? '');
      const input = {
        lockVersion: Number(data.get('lockVersion')),
        parentPageGroupId: String(data.get('parentPageGroupId') ?? '') || null,
        sortOrder: Number(data.get('sortOrder')),
        navigationHidden: data.has('navigationHidden'),
        audiences: data.getAll('audiences').map(String),
        minimumVersion: String(data.get('minimumVersion') ?? '') || null,
        relatedTools: formList(data.get('relatedTools'))
      };
      const result: any = await registry.invoke(
        'documentation.page.update-metadata',
        {
          pageGroupId,
          input,
          lockVersion: input.lockVersion
        },
        operationContextFromEditor(access, getClientAddress())
      );
      if (!result.ok) return resultFailure(result);
      return {
        success: true,
        message: 'Documentation hierarchy metadata saved.'
      };
    },

    createTranslation: async ({ request, locals, getClientAddress }: any) => {
      const access = requireEditor(locals);
      const data = await request.formData();
      const sourcePageId = String(data.get('sourcePageId') ?? '');
      const targetLocale = String(data.get('targetLocale') ?? '');
      const targetSlug = String(data.get('targetSlug') ?? '')
        .trim()
        .toLowerCase();
      const result: any = await registry.invoke(
        'page.translate',
        {
          pageId: sourcePageId,
          input: { locale: targetLocale, slug: targetSlug }
        },
        operationContextFromEditor(access, getClientAddress())
      );
      if (!result.ok) return resultFailure(result);
      const [records, configuration] = await Promise.all([
        getDocumentationRecords({ includeDrafts: true }),
        getDocumentationConfiguration()
      ]);
      const target = records.find(
        (record) =>
          record.page.locale === targetLocale && record.page.slug === targetSlug
      );
      const targetHref = target
        ? buildDocumentationNavigation(
            records.filter((record) => record.page.locale === targetLocale),
            configuration.slug
          ).byPageGroupId.get(target.page.pageGroupId)?.href
        : undefined;
      redirect(
        303,
        targetHref
          ? `${targetHref}?edit=1&translate=1`
          : `/admin/edit/${targetLocale}/${targetSlug}?translation=1&target=${targetLocale}`
      );
    },

    configuration: async ({ request, locals, getClientAddress }: any) => {
      const access = requireAdmin(locals);
      if (!access.isAdmin) {
        return fail(403, {
          success: false,
          message: 'Administrator access is required.'
        });
      }
      const data = await request.formData();
      const input = {
        lockVersion: Number(data.get('lockVersion')),
        documentationEnabled: data.has('documentationEnabled'),
        documentationSlug: String(data.get('documentationSlug') ?? '')
      };
      const result: any = await registry.invoke(
        'documentation.configuration.update',
        { input, lockVersion: input.lockVersion },
        operationContextFromEditor(access, getClientAddress())
      );
      if (!result.ok) return resultFailure(result);
      return {
        success: true,
        message: 'Documentation configuration saved.'
      };
    }
  };
}
