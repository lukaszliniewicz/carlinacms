let base = '';

/** Test-only: emulate a site configured with a base path. */
export function setBase(value: string) {
  base = value;
}

export function resolve(path: string): string {
  return base + path;
}
