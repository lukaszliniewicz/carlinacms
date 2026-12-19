export interface ContentLifecyclePage {
  id: string;
  pageGroupId: string;
  locale: string;
  kind: string;
}

export interface ContentLifecycleEvent {
  /**
   * The active database transaction. Kept opaque so the engine contract does
   * not own module schemas. Hooks run inside the publishing transaction, which
   * holds the redirect guard, so use this transaction and do not query the
   * connection pool or call a guarded service.
   */
  transaction: any;
  page: ContentLifecyclePage;
  occurredAt: Date;
}

export interface ContentTypeLifecycleContribution {
  contentType: string;
  published?(event: ContentLifecycleEvent): Promise<void>;
  unpublished?(event: ContentLifecycleEvent): Promise<void>;
}

export interface ContentTypeLifecycle {
  published(event: ContentLifecycleEvent): Promise<void>;
  unpublished(event: ContentLifecycleEvent): Promise<void>;
}

export function createContentTypeLifecycle(
  contributions: readonly ContentTypeLifecycleContribution[]
): ContentTypeLifecycle {
  const byContentType = new Map(
    contributions.map((contribution) => [
      contribution.contentType,
      contribution
    ])
  );
  return Object.freeze({
    async published(event: ContentLifecycleEvent) {
      await byContentType.get(event.page.kind)?.published?.(event);
    },
    async unpublished(event: ContentLifecycleEvent) {
      await byContentType.get(event.page.kind)?.unpublished?.(event);
    }
  });
}
