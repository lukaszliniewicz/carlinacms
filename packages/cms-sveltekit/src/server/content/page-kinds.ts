import type { CmsRegistry } from '@carlinacms/core/cms-registry';

/** A page kind an editor may choose when creating a page. */
export interface CreatablePageKind {
  readonly kind: string;
  /** Absent for the standard page, whose name is interface text. */
  readonly label?: string;
  /** The label in other interface languages, by code. */
  readonly labels?: Readonly<Record<string, string>>;
  readonly description?: string;
}

/** The core page kind every installation can create. */
export const standardPageKind = 'standard';

/** Kinds that exist once per language and are never created by an editor. */
const singletonPageKinds = new Set(['home']);

type PageKindRegistry = Pick<
  CmsRegistry,
  'contentTypes' | 'pageEditorProfiles'
>;

/**
 * Page kinds of a content type that a module routes itself, such as a News
 * article under its own path. The module moves, schedules and publishes
 * those through its own operations, so core page operations leave them
 * alone. A module kind served at the core page address, such as a contact
 * page, stays an ordinary page.
 */
export function moduleOwnedPageKinds(
  registry: Pick<CmsRegistry, 'contentTypes'>
): ReadonlySet<string> {
  return new Set(
    registry.contentTypes
      .filter(
        (contentType) =>
          contentType.id !== 'page' && Boolean(contentType.routeContributionId)
      )
      .map((contentType) => contentType.id)
  );
}

/**
 * The kinds offered when a page is created: the standard page first, then
 * the kinds of every page-editor profile for the core page content type that
 * names them for creation, in declaration order. The home page and module
 * content types are never offered.
 */
export function creatablePageKinds(
  registry: PageKindRegistry
): readonly CreatablePageKind[] {
  // A module content type is never a kind of the core page.
  const owned = new Set(registry.contentTypes.map((type) => type.id));
  const kinds: CreatablePageKind[] = [{ kind: standardPageKind }];
  const seen = new Set([standardPageKind]);
  for (const profile of registry.pageEditorProfiles) {
    if (profile.appliesTo.contentTypeId !== 'page') continue;
    if (!profile.creation) continue;
    for (const kind of profile.appliesTo.pageKinds) {
      if (seen.has(kind) || singletonPageKinds.has(kind) || owned.has(kind))
        continue;
      seen.add(kind);
      kinds.push({
        kind,
        label: profile.creation.label,
        ...(profile.creation.labels ? { labels: profile.creation.labels } : {}),
        ...(profile.creation.description
          ? { description: profile.creation.description }
          : {})
      });
    }
  }
  return kinds;
}

/** The structured content a new page of a creatable kind starts with. */
export function initialStructuredContentFor(
  registry: PageKindRegistry,
  kind: string
) {
  return registry.pageEditorProfiles.find(
    (profile) =>
      profile.appliesTo.contentTypeId === 'page' &&
      profile.creation &&
      profile.appliesTo.pageKinds.includes(kind)
  )?.creation?.initialStructuredContent;
}

export function isCreatablePageKind(
  registry: PageKindRegistry,
  kind: string
): boolean {
  return creatablePageKinds(registry).some((item) => item.kind === kind);
}
