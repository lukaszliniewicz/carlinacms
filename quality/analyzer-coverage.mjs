/**
 * Ensure an analyzer result still includes a required, known source file.
 * This guards empty or accidentally narrowed tool inputs without claiming
 * complete per-file analyzer coverage.
 *
 * @param {string} analyzer
 * @param {unknown} entries
 * @param {string} requiredSource
 */
export function assertAnalyzerCoverage(analyzer, entries, requiredSource) {
  if (!Array.isArray(entries)) {
    throw new TypeError(`${analyzer} returned an invalid result list`);
  }

  const normalizedSource = requiredSource.replaceAll('\\', '/');
  const covered = entries.some((entry) => {
    if (typeof entry !== 'object' || entry === null) return false;
    const candidate = /** @type {{filePath?: unknown, source?: unknown}} */ (
      entry
    );
    const filePath = candidate.filePath ?? candidate.source;
    if (typeof filePath !== 'string') return false;
    const normalizedPath = filePath.replaceAll('\\', '/');
    return (
      normalizedPath === normalizedSource ||
      normalizedPath.endsWith(`/${normalizedSource}`)
    );
  });

  if (!covered) {
    throw new Error(
      `${analyzer} did not report required source ${requiredSource}; analyzer output may be empty or omit configured source files`
    );
  }
}
