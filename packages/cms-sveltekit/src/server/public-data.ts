type UnknownRecord = Record<string, unknown>;

/**
 * Stable editor-only keys used across core pages and first-party modules.
 *
 * Entity-specific public queries should still return explicit public records.
 * This final route-boundary projection prevents an omitted module projection
 * from becoming anonymous SvelteKit hydration data.
 */
export const anonymousEditorialKeys = Object.freeze([
  'creditPending',
  'editableSurfaces',
  'editedSinceSeed',
  'editorProfile',
  'editorTheme',
  'hasUnpublishedChanges',
  'interfaceLanguage',
  'isLive',
  'lockVersion',
  'needsReview',
  'reviewDecision',
  'reviewedAt',
  'reviewedBy',
  'seedOwned',
  'sourceContentHash',
  'sourceMemberId',
  'sourcePageId',
  'sourceRevisionNumber',
  'sourceSnapshot',
  'translationBlockState',
  'translationFieldState',
  'translationReviewPolicy',
  'translationStatus'
] as const);

const anonymousEditorialKeySet = new Set<string>(anonymousEditorialKeys);

function isRecord(value: unknown): value is UnknownRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function projectValue(value: unknown, seen: WeakMap<object, unknown>): unknown {
  if (Array.isArray(value)) {
    if (seen.has(value)) return seen.get(value);
    const projected: unknown[] = [];
    seen.set(value, projected);
    projected.push(...value.map((item) => projectValue(item, seen)));
    return projected;
  }
  if (value instanceof Date || !isRecord(value)) return value;
  if (seen.has(value)) return seen.get(value);

  const projected: UnknownRecord = {};
  seen.set(value, projected);
  for (const [key, item] of Object.entries(value)) {
    if (anonymousEditorialKeySet.has(key)) continue;
    projected[key] = projectValue(item, seen);
  }
  return projected;
}

/**
 * Final anonymous route boundary for SvelteKit loader data.
 *
 * Call this only after page and module decorators have completed. Authenticated
 * editorial loaders must retain their full records and therefore skip it.
 */
export function projectAnonymousPublicData<T>(value: T): T {
  return projectValue(value, new WeakMap()) as T;
}
