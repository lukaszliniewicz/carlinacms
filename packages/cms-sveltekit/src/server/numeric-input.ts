export function parseBoundedInteger(
  value: unknown,
  minimum: number,
  maximum: number
) {
  if (
    value === null ||
    value === undefined ||
    (typeof value === 'string' && !value.trim())
  )
    return undefined;
  const numeric = Number(value);
  return Number.isInteger(numeric) && numeric >= minimum && numeric <= maximum
    ? numeric
    : undefined;
}

export function clampInteger(
  value: unknown,
  fallback: number,
  minimum = 0,
  maximum = 100
) {
  if (
    value === null ||
    value === undefined ||
    (typeof value === 'string' && !value.trim())
  )
    return fallback;
  const numeric = Number(value);
  return Number.isFinite(numeric)
    ? Math.max(minimum, Math.min(maximum, Math.round(numeric)))
    : fallback;
}
