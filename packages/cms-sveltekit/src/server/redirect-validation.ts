export type RedirectEdge = {
  id?: string;
  fromPath: string;
  toPath: string;
  active: boolean;
};

export function internalRedirectPath(
  value: FormDataEntryValue | string | null
) {
  const path = String(value ?? '').trim();
  return path.startsWith('/') &&
    !path.startsWith('//') &&
    !/[\r\n?#]/.test(path) &&
    path.length <= 500
    ? path
    : null;
}

export function createsRedirectLoop(
  existing: RedirectEdge[],
  candidate: { id?: string; fromPath: string; toPath: string; active: boolean }
) {
  if (!candidate.active) return false;
  const edges = new Map(
    existing
      .filter((entry) => entry.active && entry.id !== candidate.id)
      .map((entry) => [entry.fromPath, entry.toPath])
  );
  edges.set(candidate.fromPath, candidate.toPath);
  const seen = new Set<string>();
  let current = candidate.fromPath;
  while (edges.has(current)) {
    if (seen.has(current)) return true;
    seen.add(current);
    current = edges.get(current)!;
  }
  return false;
}
