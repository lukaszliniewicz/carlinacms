export type DateIdCursor = { at: Date; id: string };
export type FeaturedDateIdCursor = DateIdCursor & { featured: boolean };

export function encodeDateIdCursor(cursor: DateIdCursor) {
  return Buffer.from(
    JSON.stringify({ at: cursor.at.toISOString(), id: cursor.id }),
    'utf8'
  ).toString('base64url');
}

export function encodeFeaturedDateIdCursor(cursor: FeaturedDateIdCursor) {
  return Buffer.from(
    JSON.stringify({
      featured: cursor.featured,
      at: cursor.at.toISOString(),
      id: cursor.id
    }),
    'utf8'
  ).toString('base64url');
}

export function decodeFeaturedDateIdCursor(
  value: string | null | undefined
): FeaturedDateIdCursor | undefined {
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8')
    ) as { featured?: unknown; at?: unknown; id?: unknown };
    if (
      typeof parsed.featured !== 'boolean' ||
      typeof parsed.at !== 'string' ||
      typeof parsed.id !== 'string' ||
      !parsed.id ||
      parsed.id.length > 100
    )
      return undefined;
    const at = new Date(parsed.at);
    return Number.isNaN(at.getTime())
      ? undefined
      : { featured: parsed.featured, at, id: parsed.id };
  } catch {
    return undefined;
  }
}

export function decodeDateIdCursor(
  value: string | null | undefined
): DateIdCursor | undefined {
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8')
    ) as { at?: unknown; id?: unknown };
    if (
      typeof parsed.at !== 'string' ||
      typeof parsed.id !== 'string' ||
      !parsed.id ||
      parsed.id.length > 100
    )
      return undefined;
    const at = new Date(parsed.at);
    return Number.isNaN(at.getTime()) ? undefined : { at, id: parsed.id };
  } catch {
    return undefined;
  }
}
