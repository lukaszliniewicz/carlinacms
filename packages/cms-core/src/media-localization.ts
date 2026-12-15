export type MediaLocalizationMap = Record<string, string>;

export interface MediaLocalizationRow {
  readonly locale: string;
  readonly alt: string;
}

export interface LegacyMediaAltFields {
  readonly altEn?: string | null;
  readonly altDe?: string | null;
}

export interface MediaLocalizationInput extends LegacyMediaAltFields {
  readonly localizations?: Readonly<Record<string, unknown>> | null;
}

export const legacyMediaAltLocales = {
  altEn: 'en',
  altDe: 'de'
} as const;

export function normalizeMediaAlt(value: unknown) {
  return String(value ?? '')
    .normalize('NFC')
    .trim()
    .slice(0, 500);
}

/**
 * Builds the canonical locale-keyed representation. Legacy columns are read
 * only when an installation has not yet created the corresponding row.
 */
export function mediaLocalizationMap(
  rows: readonly MediaLocalizationRow[],
  legacy: LegacyMediaAltFields = {}
): MediaLocalizationMap {
  const localizations = Object.fromEntries(
    rows.map((row) => [row.locale, row.alt])
  );
  if (
    !Object.hasOwn(localizations, 'en') &&
    legacy.altEn !== undefined &&
    legacy.altEn !== null
  ) {
    localizations.en = legacy.altEn;
  }
  if (
    !Object.hasOwn(localizations, 'de') &&
    legacy.altDe !== undefined &&
    legacy.altDe !== null
  ) {
    localizations.de = legacy.altDe;
  }
  return localizations;
}

/**
 * Converts both the canonical input map and the temporary legacy fields into
 * one write set. A canonical map entry wins when both shapes are supplied.
 */
export function mediaLocalizationChanges(
  input: MediaLocalizationInput
): MediaLocalizationMap {
  const changes = Object.fromEntries(
    Object.entries(input.localizations ?? {}).map(([locale, alt]) => [
      locale,
      normalizeMediaAlt(alt)
    ])
  );
  if (!Object.hasOwn(changes, 'en') && input.altEn !== undefined)
    changes.en = normalizeMediaAlt(input.altEn);
  if (!Object.hasOwn(changes, 'de') && input.altDe !== undefined)
    changes.de = normalizeMediaAlt(input.altDe);
  return changes;
}

export function applyMediaLocalizationChanges(
  current: Readonly<MediaLocalizationMap>,
  changes: Readonly<MediaLocalizationMap>
): MediaLocalizationMap {
  return { ...current, ...changes };
}

/** Mirrors canonical English and German rows into the deprecated columns. */
export function legacyMediaAltFields(
  localizations: Readonly<MediaLocalizationMap>,
  fallback: LegacyMediaAltFields = {}
) {
  return {
    altEn: localizations.en ?? fallback.altEn ?? '',
    altDe: localizations.de ?? fallback.altDe ?? ''
  };
}

export function groupMediaLocalizations(
  rows: readonly (MediaLocalizationRow & { readonly mediaId: string })[]
) {
  const grouped = new Map<string, MediaLocalizationMap>();
  for (const row of rows) {
    const localizations = grouped.get(row.mediaId) ?? {};
    localizations[row.locale] = row.alt;
    grouped.set(row.mediaId, localizations);
  }
  return grouped;
}
