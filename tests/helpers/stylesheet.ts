import { readFileSync } from 'node:fs';

/** A stylesheet's text with its relative imports inlined, as a build does. */
export function stylesheet(relative: string): string {
  const read = (url: URL): string =>
    readFileSync(url, 'utf8').replace(
      /@import '(\.[^']+)';/gu,
      (_, path: string) => read(new URL(path, url))
    );
  return read(new URL(`../../${relative}`, import.meta.url));
}
