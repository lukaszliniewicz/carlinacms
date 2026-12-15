import { documentationIndexPath, documentationPagePath } from './paths';
import type {
  DocumentationRecord,
  DocumentationSearchResult,
  DocumentationTreeNode
} from './types';
import { documentationPlainText } from './outline';

export interface DocumentationNavigation {
  tree: DocumentationTreeNode[];
  flat: DocumentationTreeNode[];
  byPageGroupId: Map<string, DocumentationTreeNode>;
  routablePageGroupIds: string[];
  orphanPageGroupIds: string[];
  cyclePageGroupIds: string[];
}

const compareNodes = (
  left: DocumentationTreeNode,
  right: DocumentationTreeNode
) =>
  left.sortOrder - right.sortOrder ||
  left.title.localeCompare(right.title, left.locale) ||
  left.pageGroupId.localeCompare(right.pageGroupId);

export function buildDocumentationNavigation(
  records: readonly DocumentationRecord[],
  documentationSlug = 'docs'
): DocumentationNavigation {
  const recordByGroup = new Map(
    records.map((record) => [record.page.pageGroupId, record])
  );
  const childrenByParent = new Map<string | undefined, DocumentationRecord[]>();
  const orphanPageGroupIds: string[] = [];
  for (const record of records) {
    const requestedParent = record.metadata.parentPageGroupId;
    if (requestedParent && !recordByGroup.has(requestedParent)) {
      orphanPageGroupIds.push(record.page.pageGroupId);
    }
    // Keep an orphan attached to its missing parent key. Promoting it to a
    // root would silently invent a shorter public URL for a locale whose
    // translated ancestor is not available.
    const children = childrenByParent.get(requestedParent) ?? [];
    children.push(record);
    childrenByParent.set(requestedParent, children);
  }

  const flat: DocumentationTreeNode[] = [];
  const byPageGroupId = new Map<string, DocumentationTreeNode>();
  const cyclePageGroupIds = new Set<string>();
  const completed = new Set<string>();

  const visit = (
    record: DocumentationRecord,
    ancestors: string[],
    active: Set<string>
  ): DocumentationTreeNode | undefined => {
    const pageGroupId = record.page.pageGroupId;
    if (active.has(pageGroupId)) {
      for (const id of active) cyclePageGroupIds.add(id);
      cyclePageGroupIds.add(pageGroupId);
      return undefined;
    }
    const previous = byPageGroupId.get(pageGroupId);
    if (completed.has(pageGroupId) && previous) return previous;

    const nextActive = new Set(active).add(pageGroupId);
    const href = documentationPagePath(
      record.page.locale,
      [...ancestors, record.page.slug],
      documentationSlug
    );
    const node: DocumentationTreeNode = {
      id: pageGroupId,
      pageGroupId,
      pageId: record.page.id,
      parentPageGroupId: record.metadata.parentPageGroupId,
      locale: record.page.locale,
      slug: record.page.slug,
      title: record.page.h1,
      introduction: record.page.introduction,
      href,
      status: record.page.status,
      translationStatus: record.page.translationStatus,
      needsReview: record.page.needsReview === true,
      navigationHidden: record.metadata.navigationHidden,
      audiences: record.metadata.audiences,
      minimumVersion: record.metadata.minimumVersion,
      relatedTools: record.metadata.relatedTools,
      sortOrder: record.metadata.sortOrder,
      lockVersion: record.metadata.lockVersion,
      children: []
    };
    byPageGroupId.set(pageGroupId, node);
    node.children = (childrenByParent.get(pageGroupId) ?? [])
      .map((child) =>
        visit(child, [...ancestors, record.page.slug], nextActive)
      )
      .filter((child): child is DocumentationTreeNode => Boolean(child))
      .sort(compareNodes);
    completed.add(pageGroupId);
    flat.push(node);
    return node;
  };

  const tree = (childrenByParent.get(undefined) ?? [])
    .map((record) => visit(record, [], new Set()))
    .filter((node): node is DocumentationTreeNode => Boolean(node))
    .sort(compareNodes);

  const routablePageGroupIds: string[] = [];
  const collectRoutable = (nodes: readonly DocumentationTreeNode[]) => {
    for (const node of nodes) {
      routablePageGroupIds.push(node.pageGroupId);
      collectRoutable(node.children);
    }
  };
  collectRoutable(tree);

  // A cycle with no root is not reached by the normal traversal. Visit each
  // remaining record so health reporting stays complete while public route
  // resolution still refuses the cyclic branch.
  for (const record of records) {
    if (!completed.has(record.page.pageGroupId)) {
      visit(record, [], new Set());
    }
  }

  flat.sort((left, right) => left.href.localeCompare(right.href));
  return {
    tree,
    flat,
    byPageGroupId,
    routablePageGroupIds: routablePageGroupIds.sort(),
    orphanPageGroupIds: orphanPageGroupIds.sort(),
    cyclePageGroupIds: [...cyclePageGroupIds].sort()
  };
}

export function documentationBreadcrumbs(
  navigation: DocumentationNavigation,
  targetPageGroupId: string,
  documentationLabel: string,
  documentationSlug = 'docs'
): Array<{ name: string; path: string }> {
  const target = navigation.byPageGroupId.get(targetPageGroupId);
  if (!target) return [];
  const lineage: DocumentationTreeNode[] = [];
  let current: DocumentationTreeNode | undefined = target;
  const seen = new Set<string>();
  while (current && !seen.has(current.pageGroupId)) {
    lineage.unshift(current);
    seen.add(current.pageGroupId);
    current = current.parentPageGroupId
      ? navigation.byPageGroupId.get(current.parentPageGroupId)
      : undefined;
  }
  return [
    {
      name: documentationLabel,
      path: documentationIndexPath(target.locale, documentationSlug)
    },
    ...lineage.map((node) => ({ name: node.title, path: node.href }))
  ];
}

export function documentationReadingOrder(
  tree: readonly DocumentationTreeNode[]
): DocumentationTreeNode[] {
  const ordered: DocumentationTreeNode[] = [];
  const visit = (nodes: readonly DocumentationTreeNode[]) => {
    for (const node of nodes) {
      if (!node.navigationHidden) ordered.push(node);
      visit(node.children);
    }
  };
  visit(tree);
  return ordered;
}

/**
 * Removes hidden navigation links while promoting their visible descendants,
 * so hiding a landing page cannot make an otherwise visible subtree vanish.
 */
export function visibleDocumentationTree(
  tree: readonly DocumentationTreeNode[]
): DocumentationTreeNode[] {
  return tree.flatMap((node) => {
    const children = visibleDocumentationTree(node.children);
    return node.navigationHidden ? children : [{ ...node, children }];
  });
}

function searchTokens(value: string): string[] {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .split(/[^\p{L}\p{N}_-]+/u)
    .filter((token) => token.length > 1);
}

export function searchDocumentationRecords(
  records: readonly DocumentationRecord[],
  query: string,
  documentationSlug = 'docs',
  limit = 20
): DocumentationSearchResult[] {
  const normalizedQuery = searchTokens(query);
  if (!normalizedQuery.length) return [];
  const navigation = buildDocumentationNavigation(records, documentationSlug);
  return records
    .flatMap((record): DocumentationSearchResult[] => {
      if (record.page.seo.excludeFromSearch) return [];
      const node = navigation.byPageGroupId.get(record.page.pageGroupId);
      if (
        !node ||
        !navigation.routablePageGroupIds.includes(node.pageGroupId)
      ) {
        return [];
      }
      const title = searchTokens(record.page.h1);
      const introduction = searchTokens(record.page.introduction);
      const body = searchTokens(documentationPlainText(record.page.bodyHtml));
      const score = normalizedQuery.reduce((total, token) => {
        const exactTitle = title.includes(token) ? 12 : 0;
        const prefixTitle = title.some((value) => value.startsWith(token))
          ? 6
          : 0;
        const introductionMatches = introduction.filter(
          (value) => value === token || value.startsWith(token)
        ).length;
        const bodyMatches = body.filter(
          (value) => value === token || value.startsWith(token)
        ).length;
        return (
          total +
          exactTitle +
          prefixTitle +
          introductionMatches * 4 +
          Math.min(bodyMatches, 8)
        );
      }, 0);
      if (!score) return [];
      const breadcrumbs = node.href
        .split('/')
        .slice(3, -1)
        .map(
          (slug) =>
            navigation.flat.find((candidate) => candidate.slug === slug)
              ?.title ?? slug
        );
      return [
        {
          pageGroupId: record.page.pageGroupId,
          title: record.page.h1,
          introduction: record.page.introduction,
          href: node.href,
          breadcrumbs,
          audiences: record.metadata.audiences,
          minimumVersion: record.metadata.minimumVersion,
          score
        }
      ];
    })
    .sort(
      (left, right) =>
        right.score - left.score || left.title.localeCompare(right.title)
    )
    .slice(0, Math.min(Math.max(limit, 1), 50));
}
