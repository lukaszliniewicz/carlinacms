export function affectedRowCount(result: unknown) {
  const header = Array.isArray(result) ? result[0] : result;
  if (!header || typeof header !== 'object' || !('affectedRows' in header))
    return 0;
  const count = Number((header as { affectedRows?: unknown }).affectedRows);
  return Number.isFinite(count) ? count : 0;
}
