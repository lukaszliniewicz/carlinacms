import sanitizeHtml from 'sanitize-html';
import sharp from 'sharp';

const svgTags = [
  'svg',
  'g',
  'defs',
  'title',
  'desc',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'linearGradient',
  'radialGradient',
  'stop',
  'clipPath',
  'mask',
  'symbol',
  'use',
  'text',
  'tspan'
];

const svgAttributes = [
  'id',
  'role',
  'aria-hidden',
  'aria-label',
  'aria-labelledby',
  'focusable',
  'xmlns',
  'xmlns:xlink',
  'width',
  'height',
  'viewBox',
  'preserveAspectRatio',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'd',
  'points',
  'pathLength',
  'transform',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'stroke-dashoffset',
  'opacity',
  'clip-path',
  'clip-rule',
  'clipPathUnits',
  'mask',
  'maskUnits',
  'maskContentUnits',
  'gradientUnits',
  'gradientTransform',
  'spreadMethod',
  'offset',
  'stop-color',
  'stop-opacity',
  'vector-effect',
  'paint-order',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'letter-spacing',
  'text-anchor'
];

const localSvgReference = /^#[A-Za-z_][A-Za-z0-9_.:-]*$/;
const localSvgUrl = /^url\(\s*#[A-Za-z_][A-Za-z0-9_.:-]*\s*\)$/i;
const svgUrlAttributes = ['clip-path', 'fill', 'mask', 'stroke'];

function assertSvgHasNoActiveContent(source: string) {
  if (
    /<\s*\/?\s*(?:script|foreignObject|iframe|object|embed|image|a|style|animate|animateMotion|animateTransform|set)\b/i.test(
      source
    ) ||
    /\son[a-z0-9_.:-]+\s*=/i.test(source)
  ) {
    throw new Error(
      'SVG files may not contain scripts, embedded documents, animation, or event handlers.'
    );
  }
  for (const match of source.matchAll(
    /\s(?:href|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi
  )) {
    if (!localSvgReference.test((match[1] ?? match[2] ?? '').trim())) {
      throw new Error('SVG references must target a local fragment.');
    }
  }
  for (const match of source.matchAll(/url\s*\(\s*([^)]+?)\s*\)/gi)) {
    const value = match[1].trim().replace(/^(['"])(.*)\1$/, '$2');
    if (!localSvgReference.test(value)) {
      throw new Error('SVG paint references must target a local fragment.');
    }
  }
}

function sanitizeSvgMarkup(source: string) {
  const sanitized = sanitizeHtml(source.normalize('NFC'), {
    allowedTags: svgTags,
    allowedAttributes: {
      '*': svgAttributes,
      use: ['href', 'xlink:href']
    },
    allowedSchemes: [],
    allowProtocolRelative: false,
    parser: {
      lowerCaseTags: false,
      lowerCaseAttributeNames: false
    },
    transformTags: {
      '*': (tagName, attributes) => {
        const attribs = { ...attributes };
        if (tagName === 'svg') {
          attribs.xmlns = 'http://www.w3.org/2000/svg';
        }
        for (const name of ['href', 'xlink:href']) {
          if (attribs[name] && !localSvgReference.test(attribs[name])) {
            delete attribs[name];
          }
        }
        for (const name of svgUrlAttributes) {
          const value = attribs[name];
          if (value && /url\s*\(/i.test(value) && !localSvgUrl.test(value)) {
            delete attribs[name];
          }
        }
        return { tagName, attribs };
      }
    },
    exclusiveFilter(frame) {
      return (
        frame.tag === 'use' &&
        !localSvgReference.test(
          frame.attribs.href ?? frame.attribs['xlink:href'] ?? ''
        )
      );
    }
  }).trim();
  if (
    !/^<svg(?:\s|>)/.test(sanitized) ||
    !/<\/svg>$/.test(sanitized) ||
    (sanitized.match(/<svg(?:\s|>)/g) ?? []).length !== 1
  ) {
    throw new Error('The file must contain one SVG root element.');
  }
  return sanitized;
}

function hasIntrinsicSvgGeometry(markup: string) {
  const opening = markup.match(/^<svg\b([^>]*)>/)?.[1] ?? '';
  const attribute = (name: string) =>
    opening
      .match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]+)"|'([^']+)')`))
      ?.slice(1)
      .find(Boolean);
  const positiveLength = (value?: string) =>
    Boolean(
      value &&
      /^(?:\d+(?:\.\d+)?|\.\d+)(?:px|pt|pc|mm|cm|in)?$/.test(value.trim()) &&
      Number.parseFloat(value) > 0
    );
  const viewBox = attribute('viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  return (
    (positiveLength(attribute('width')) &&
      positiveLength(attribute('height'))) ||
    Boolean(
      viewBox &&
      viewBox.length === 4 &&
      viewBox.every(Number.isFinite) &&
      viewBox[2] > 0 &&
      viewBox[3] > 0
    )
  );
}

export async function prepareSvgUpload(source: Uint8Array) {
  let decoded: string;
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(source);
  } catch {
    throw new Error('SVG files must use valid UTF-8 text.');
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(decoded)) {
    throw new Error('SVG document types and entities are not accepted.');
  }
  assertSvgHasNoActiveContent(decoded);
  const markup = sanitizeSvgMarkup(decoded);
  if (!hasIntrinsicSvgGeometry(markup)) {
    throw new Error(
      'SVG logos need positive intrinsic dimensions or a viewBox.'
    );
  }
  const buffer = Buffer.from(markup, 'utf8');
  let metadata: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
  try {
    metadata = await sharp(buffer, {
      failOn: 'error',
      limitInputPixels: 40_000_000
    }).metadata();
  } catch {
    throw new Error('The SVG could not be rendered safely.');
  }
  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  const aspectRatio = width / height;
  if (
    metadata.format !== 'svg' ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > 40_000_000 ||
    aspectRatio < 0.01 ||
    aspectRatio > 100
  ) {
    throw new Error(
      'SVG logos need safe positive intrinsic dimensions or a viewBox.'
    );
  }
  return { buffer, width, height };
}
