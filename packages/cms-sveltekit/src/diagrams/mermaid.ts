export const MERMAID_MAX_SOURCE_LENGTH = 20_000;
export const MERMAID_MAX_EDGES = 500;

export type MermaidDiagramInput = {
  source: string;
  title: string;
  description: string;
  caption?: string;
  blockId?: string;
};

export type MermaidValidationResult =
  { ok: true; diagramType: string } | { ok: false; message: string };

type MermaidApi = typeof import('mermaid').default;

let mermaidPromise: Promise<MermaidApi> | undefined;
let mermaidQueue: Promise<void> = Promise.resolve();
let renderSequence = 0;

const secureConfigurationKeys = [
  'secure',
  'securityLevel',
  'startOnLoad',
  'maxTextSize',
  'maxEdges',
  'suppressErrorRendering',
  'theme',
  'themeVariables',
  'themeCSS',
  'fontFamily',
  'htmlLabels',
  'look',
  'layout'
] as const;

const loadMermaid = () => {
  mermaidPromise ??= import('mermaid').then((module) => module.default);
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

const normalizeSource = (source: string) =>
  source.normalize('NFC').replace(/\r\n?/g, '\n').trim();

const unsupportedConfiguration = (source: string) =>
  /%%\{\s*(?:init|initialize)\s*:/i.test(source) ||
  /^---\s*$[\s\S]*?^\s*config\s*:/im.test(source);

const decodedCodePoint = (value: string, radix: number, fallback: string) => {
  const codePoint = Number.parseInt(value, radix);
  return Number.isInteger(codePoint) &&
    codePoint >= 0 &&
    codePoint <= 0x10ffff &&
    !(codePoint >= 0xd800 && codePoint <= 0xdfff)
    ? String.fromCodePoint(codePoint)
    : fallback;
};

const decodeHtmlEntities = (value: string) =>
  value.replace(
    /&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos));/gi,
    (match, decimal: string, hexadecimal: string, named: string) => {
      if (decimal) return decodedCodePoint(decimal, 10, match);
      if (hexadecimal) {
        return decodedCodePoint(hexadecimal, 16, match);
      }
      return (
        (
          {
            amp: '&',
            lt: '<',
            gt: '>',
            quot: '"',
            apos: "'"
          } as Record<string, string>
        )[named.toLowerCase()] ?? match
      );
    }
  );

const attributeValue = (attributes: string, name: string) => {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(
    `(?:^|\\s)${escapedName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    'i'
  ).exec(attributes);
  const value = match?.[1] ?? match?.[2];
  return value === undefined ? undefined : decodeHtmlEntities(value);
};

const elementText = (html: string) =>
  decodeHtmlEntities(html.replace(/<[^>]+>/g, ''));

export function extractMermaidDiagramInputs(
  html: string
): MermaidDiagramInput[] {
  const diagrams: MermaidDiagramInput[] = [];
  for (const figure of html.matchAll(
    /<figure\b([^>]*)>([\s\S]*?)<\/figure>/gi
  )) {
    if (attributeValue(figure[1], 'data-content-block') !== 'mermaid') continue;
    const pre = /<pre\b[^>]*>([\s\S]*?)<\/pre>/i.exec(figure[2]);
    const code = pre
      ? /<code\b[^>]*>([\s\S]*?)<\/code>/i.exec(pre[1])
      : undefined;
    const caption = /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i.exec(
      figure[2]
    );
    diagrams.push({
      source: elementText(code?.[1] ?? ''),
      title: attributeValue(figure[1], 'data-diagram-title') ?? '',
      description: attributeValue(figure[1], 'data-diagram-description') ?? '',
      caption: elementText(caption?.[1] ?? '').trim(),
      blockId: attributeValue(figure[1], 'data-block-id')
    });
  }
  return diagrams;
}

export function validateMermaidInput(
  input: MermaidDiagramInput
): MermaidValidationResult | undefined {
  const source = normalizeSource(input.source);
  if (!source) {
    return { ok: false, message: 'Add a Mermaid diagram definition.' };
  }
  if (source.length > MERMAID_MAX_SOURCE_LENGTH) {
    return {
      ok: false,
      message: `Mermaid source must not exceed ${MERMAID_MAX_SOURCE_LENGTH.toLocaleString('en')} characters.`
    };
  }
  if (!input.title.normalize('NFC').trim()) {
    return {
      ok: false,
      message: 'Every Mermaid diagram needs an accessible title.'
    };
  }
  if (!input.description.normalize('NFC').trim()) {
    return {
      ok: false,
      message: 'Every Mermaid diagram needs an accessible description.'
    };
  }
  if (unsupportedConfiguration(source)) {
    return {
      ok: false,
      message:
        'Mermaid configuration directives are not allowed; the implementation owns diagram security and presentation.'
    };
  }
  return undefined;
}

export const mermaidConfiguration = (
  themeVariables?: Record<string, string>
) => ({
  startOnLoad: false,
  securityLevel: 'strict' as const,
  secure: [...secureConfigurationKeys],
  suppressErrorRendering: true,
  maxTextSize: MERMAID_MAX_SOURCE_LENGTH,
  maxEdges: MERMAID_MAX_EDGES,
  deterministicIds: true,
  htmlLabels: false,
  flowchart: { htmlLabels: false, useMaxWidth: true },
  theme: 'base' as const,
  themeVariables,
  logLevel: 'fatal' as const
});

const cssValue = (
  styles: CSSStyleDeclaration,
  property: string,
  fallback: string
) => styles.getPropertyValue(property).trim() || fallback;

export function mermaidThemeVariables(
  host: HTMLElement
): Record<string, string> {
  const styles = getComputedStyle(host);
  const text = cssValue(
    styles,
    '--cms-diagram-text',
    styles.color || '#172033'
  );
  const background = cssValue(styles, '--cms-diagram-background', '#ffffff');
  const surface = cssValue(styles, '--cms-diagram-surface', '#eef2ff');
  const alternate = cssValue(styles, '--cms-diagram-surface-alt', '#f5f7fb');
  const accent = cssValue(styles, '--cms-diagram-accent', '#3858d6');
  const border = cssValue(styles, '--cms-diagram-border', '#6b7280');
  const line = cssValue(styles, '--cms-diagram-line', border);
  return {
    background,
    primaryColor: surface,
    primaryTextColor: text,
    primaryBorderColor: border,
    secondaryColor: alternate,
    secondaryTextColor: text,
    secondaryBorderColor: border,
    tertiaryColor: background,
    tertiaryTextColor: text,
    tertiaryBorderColor: border,
    lineColor: line,
    textColor: text,
    mainBkg: surface,
    secondBkg: alternate,
    nodeBorder: border,
    clusterBkg: alternate,
    clusterBorder: border,
    edgeLabelBackground: background,
    noteBkgColor: alternate,
    noteTextColor: text,
    noteBorderColor: border,
    actorBkg: surface,
    actorBorder: border,
    actorTextColor: text,
    signalColor: line,
    signalTextColor: text,
    labelBoxBkgColor: background,
    labelBoxBorderColor: border,
    labelTextColor: text,
    activationBkgColor: alternate,
    activationBorderColor: accent,
    fontFamily: styles.fontFamily || 'sans-serif'
  };
}

const accessibleSvg = (
  svg: string,
  title: string,
  description: string,
  identifier: string
) => {
  const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = document.documentElement;
  if (root.localName !== 'svg') {
    throw new Error('Mermaid did not return an SVG diagram.');
  }
  root
    .querySelectorAll('script, foreignObject')
    .forEach((element) => element.remove());
  root.querySelectorAll('*').forEach((element) => {
    for (const attribute of [...element.attributes]) {
      if (/^on/i.test(attribute.name)) {
        element.removeAttribute(attribute.name);
      }
      if (
        /^(?:href|xlink:href)$/i.test(attribute.name) &&
        !attribute.value.startsWith('#')
      ) {
        element.removeAttribute(attribute.name);
      }
    }
  });
  for (const element of [
    ...root.querySelectorAll(':scope > title, :scope > desc')
  ]) {
    element.remove();
  }
  const namespace = 'http://www.w3.org/2000/svg';
  const titleElement = document.createElementNS(namespace, 'title');
  const descriptionElement = document.createElementNS(namespace, 'desc');
  const titleId = `${identifier}-title`;
  const descriptionId = `${identifier}-description`;
  titleElement.id = titleId;
  titleElement.textContent = title.normalize('NFC').trim();
  descriptionElement.id = descriptionId;
  descriptionElement.textContent = description.normalize('NFC').trim();
  root.prepend(descriptionElement);
  root.prepend(titleElement);
  root.setAttribute('role', 'img');
  root.setAttribute('aria-labelledby', titleId);
  root.setAttribute('aria-describedby', descriptionId);
  root.setAttribute('width', '100%');
  root.removeAttribute('height');
  return new XMLSerializer().serializeToString(root);
};

export async function renderMermaidSvg(
  input: MermaidDiagramInput,
  host: HTMLElement
): Promise<{ svg: string; diagramType: string }> {
  const contractError = validateMermaidInput(input);
  if (contractError?.ok === false) {
    throw new Error(contractError.message);
  }
  const source = normalizeSource(input.source);
  return withMermaid(async (mermaid) => {
    const identifier = `cms-mermaid-${++renderSequence}`;
    mermaid.initialize(mermaidConfiguration(mermaidThemeVariables(host)));
    const parsed = await mermaid.parse(source);
    if (!parsed) {
      throw new Error('The Mermaid definition contains invalid syntax.');
    }
    const rendered = await mermaid.render(identifier, source);
    return {
      svg: accessibleSvg(
        rendered.svg,
        input.title,
        input.description,
        identifier
      ),
      diagramType: parsed.diagramType
    };
  });
}
