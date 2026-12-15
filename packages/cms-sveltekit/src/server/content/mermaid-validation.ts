import createDOMPurify from 'dompurify';
import { createRequire } from 'node:module';
import {
  mermaidConfiguration,
  validateMermaidInput,
  type MermaidDiagramInput,
  type MermaidValidationResult
} from '../../diagrams/mermaid';

type MermaidApi = typeof import('mermaid').default;

let mermaidPromise: Promise<MermaidApi> | undefined;
let mermaidQueue: Promise<void> = Promise.resolve();
const nodeRequire = createRequire(import.meta.url);

const prepareNodeDomPurify = () => {
  const factory = createDOMPurify as typeof createDOMPurify &
    Record<string, unknown>;
  if (typeof factory.sanitize === 'function') return;
  // Keep jsdom's CommonJS files and relative stylesheet/worker resources in
  // their installed Node package context, outside both SSR bundling passes.
  const { JSDOM } = nodeRequire(
    '@carlinacms/sveltekit/server/native-jsdom'
  ) as Pick<typeof import('jsdom'), 'JSDOM'>;
  const window = new JSDOM('<!doctype html><html><body></body></html>').window;
  const purifier = createDOMPurify(
    window as unknown as Parameters<typeof createDOMPurify>[0]
  ) as typeof createDOMPurify & Record<string, unknown>;
  for (const key of Object.keys(purifier)) {
    const value = purifier[key];
    factory[key] = typeof value === 'function' ? value.bind(purifier) : value;
  }
};

const loadMermaid = () => {
  mermaidPromise ??= (async () => {
    prepareNodeDomPurify();
    return (await import('mermaid')).default;
  })();
  return mermaidPromise;
};

const withMermaid = <T>(
  operation: (mermaid: MermaidApi) => Promise<T>
): Promise<T> => {
  const result = mermaidQueue.then(async () => operation(await loadMermaid()));
  mermaidQueue = result.then(
    () => undefined,
    () => undefined
  );
  return result;
};

const conciseError = (cause: unknown) => {
  const message =
    cause instanceof Error
      ? cause.message
      : 'The Mermaid definition is invalid.';
  return (
    message.replace(/\s+/g, ' ').trim().slice(0, 500) ||
    'The Mermaid definition is invalid.'
  );
};

export async function validateMermaidSource(
  input: MermaidDiagramInput
): Promise<MermaidValidationResult> {
  const contractError = validateMermaidInput(input);
  if (contractError) return contractError;
  const source = input.source.normalize('NFC').replace(/\r\n?/g, '\n').trim();
  return withMermaid(async (mermaid) => {
    try {
      mermaid.initialize(mermaidConfiguration());
      const parsed = await mermaid.parse(source);
      return parsed
        ? { ok: true, diagramType: parsed.diagramType }
        : {
            ok: false,
            message: 'The Mermaid definition contains invalid syntax.'
          };
    } catch (cause) {
      return { ok: false, message: conciseError(cause) };
    }
  });
}
