import { translateInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';
import { currentInterfaceLanguage } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
import { editorText } from './editor.text';

const text = (
  key:
    | 'docxInvalidSize'
    | 'docxTooLong'
    | 'docxCouldNotConvert'
    | 'docxTooManyImages'
    | 'docxTooLarge',
  params?: { count: number }
): string =>
  translateInterfaceText(editorText, currentInterfaceLanguage(), key, params);

export const DOCX_MAX_BYTES = 15 * 1024 * 1024;
export const DOCX_MAX_IMAGES = 50;
export const DOCX_MAX_HTML_BYTES = 225_000;

export type DocxImportedImage = {
  id: string;
  contentType: string;
  data: ArrayBuffer;
};

export type DocxConversion = {
  html: string;
  messages: string[];
  images: DocxImportedImage[];
};

export type ImportedMediaAsset = {
  id: string;
  src: string;
  width?: number | null;
  height?: number | null;
};

type WorkerResponse =
  | { ok: true; conversion: DocxConversion }
  | { ok: false; message: string }
  | { ok: false; code: 'docxCouldNotConvert' };

export function convertDocx(arrayBuffer: ArrayBuffer): Promise<DocxConversion> {
  if (!arrayBuffer.byteLength || arrayBuffer.byteLength > DOCX_MAX_BYTES) {
    return Promise.reject(new Error(text('docxInvalidSize')));
  }

  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL('./docx-import.worker.ts', import.meta.url),
      { type: 'module' }
    );
    const timeout = window.setTimeout(() => {
      worker.terminate();
      reject(new Error(text('docxTooLong')));
    }, 30_000);
    const finish = () => {
      window.clearTimeout(timeout);
      worker.terminate();
    };
    worker.onerror = () => {
      finish();
      reject(new Error(text('docxCouldNotConvert')));
    };
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      finish();
      if (!event.data.ok) {
        reject(
          new Error(
            'code' in event.data ? text(event.data.code) : event.data.message
          )
        );
        return;
      }
      const conversion = event.data.conversion;
      if (conversion.images.length > DOCX_MAX_IMAGES) {
        reject(
          new Error(text('docxTooManyImages', { count: DOCX_MAX_IMAGES }))
        );
        return;
      }
      if (new Blob([conversion.html]).size > DOCX_MAX_HTML_BYTES) {
        reject(new Error(text('docxTooLarge')));
        return;
      }
      resolve(conversion);
    };
    worker.postMessage({ arrayBuffer }, [arrayBuffer]);
  });
}

const safeHref = (href: string) => {
  const value = href.trim();
  if (!value || value.startsWith('#')) return null;
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  try {
    const url = new URL(value);
    return ['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol)
      ? value
      : null;
  } catch {
    return null;
  }
};

const replaceTag = (element: Element, tagName: string) => {
  const replacement = element.ownerDocument.createElement(tagName);
  while (element.firstChild) replacement.append(element.firstChild);
  element.replaceWith(replacement);
  return replacement;
};

const tableSpan = (value: string | null) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 1 && parsed <= 20
    ? String(parsed)
    : null;
};

const makeFigure = (document: Document, asset: ImportedMediaAsset) => {
  const figure = document.createElement('figure');
  figure.dataset.mediaId = asset.id;
  figure.dataset.focalX = '50';
  figure.dataset.focalY = '50';
  const image = document.createElement('img');
  image.src = asset.src;
  image.alt = '';
  image.loading = 'lazy';
  image.decoding = 'async';
  image.style.objectPosition = '50% 50%';
  if (asset.width) image.width = asset.width;
  if (asset.height) image.height = asset.height;
  figure.append(image, document.createElement('figcaption'));
  return figure;
};

export function inspectDocxHtml(html: string) {
  const document = new DOMParser().parseFromString(html, 'text/html');
  const text = document.body.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  return {
    approximateBlocks: document.body.children.length,
    tables: document.querySelectorAll('table').length,
    images: document.querySelectorAll('img').length,
    headings: document.querySelectorAll('h1, h2, h3, h4, h5, h6').length,
    lists: document.querySelectorAll('ul, ol').length,
    excerpt: text.slice(0, 360)
  };
}

export function normalizeDocxHtml(
  html: string,
  assets: Map<string, ImportedMediaAsset>
) {
  const document = new DOMParser().parseFromString(html, 'text/html');
  const body = document.body;

  body
    .querySelectorAll(
      'script, style, iframe, object, embed, form, input, button, textarea, select, meta, link, hr'
    )
    .forEach((element) => element.remove());

  body.querySelectorAll('h1').forEach((element) => replaceTag(element, 'h2'));
  body
    .querySelectorAll('h4, h5, h6')
    .forEach((element) => replaceTag(element, 'h3'));
  body.querySelectorAll('pre').forEach((element) => replaceTag(element, 'p'));
  body
    .querySelectorAll('s, del, u, sup, sub, code')
    .forEach((element) => element.replaceWith(...element.childNodes));

  body.querySelectorAll<HTMLAnchorElement>('a').forEach((anchor) => {
    const href = safeHref(anchor.getAttribute('href') ?? '');
    for (const attribute of [...anchor.attributes])
      anchor.removeAttribute(attribute.name);
    if (href) anchor.setAttribute('href', href);
  });

  const imageParagraphs = new Set(
    [...body.querySelectorAll('img')]
      .map((image) => image.closest('p'))
      .filter((paragraph): paragraph is HTMLParagraphElement =>
        Boolean(paragraph)
      )
  );
  for (const paragraph of imageParagraphs) {
    const images = [...paragraph.querySelectorAll<HTMLImageElement>('img')];
    const figures = images
      .map((image) => assets.get(image.getAttribute('src') ?? ''))
      .filter((asset): asset is ImportedMediaAsset => Boolean(asset))
      .map((asset) => makeFigure(document, asset));
    const copy = paragraph.cloneNode(true) as HTMLParagraphElement;
    copy.querySelectorAll('img').forEach((image) => image.remove());
    const onlyImages =
      !copy.textContent?.trim() && !copy.querySelector(':not(br)');
    if (onlyImages) {
      const fragment = document.createDocumentFragment();
      figures.forEach((figure) => fragment.append(figure));
      paragraph.replaceWith(fragment);
    } else {
      paragraph.querySelectorAll('img').forEach((image) => image.remove());
      let cursor: Element = paragraph;
      for (const figure of figures) {
        cursor.after(figure);
        cursor = figure;
      }
    }
  }
  body.querySelectorAll<HTMLImageElement>('img').forEach((image) => {
    const asset = assets.get(image.getAttribute('src') ?? '');
    if (asset) image.replaceWith(makeFigure(document, asset));
    else image.remove();
  });

  body.querySelectorAll('td, th').forEach((cell) => {
    const colspan = tableSpan(cell.getAttribute('colspan'));
    const rowspan = tableSpan(cell.getAttribute('rowspan'));
    for (const attribute of [...cell.attributes])
      cell.removeAttribute(attribute.name);
    if (colspan) cell.setAttribute('colspan', colspan);
    if (rowspan) cell.setAttribute('rowspan', rowspan);
    if (!cell.childNodes.length) cell.append(document.createElement('p'));
  });

  const preservedAttributes = new Set([
    'href',
    'colspan',
    'rowspan',
    'src',
    'alt',
    'width',
    'height',
    'loading',
    'decoding',
    'style',
    'data-media-id',
    'data-focal-x',
    'data-focal-y'
  ]);
  body.querySelectorAll('*').forEach((element) => {
    for (const attribute of [...element.attributes]) {
      if (!preservedAttributes.has(attribute.name))
        element.removeAttribute(attribute.name);
    }
  });

  const allowedTopLevel = new Set([
    'P',
    'H2',
    'H3',
    'UL',
    'OL',
    'BLOCKQUOTE',
    'TABLE',
    'FIGURE'
  ]);
  for (const child of [...body.children]) {
    if (allowedTopLevel.has(child.tagName)) continue;
    if (['DIV', 'SECTION', 'ARTICLE', 'MAIN'].includes(child.tagName))
      child.replaceWith(...child.childNodes);
    else if (child.textContent?.trim()) replaceTag(child, 'p');
    else child.remove();
  }

  for (const node of [...body.childNodes]) {
    if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
    const paragraph = document.createElement('p');
    paragraph.textContent = node.textContent;
    node.replaceWith(paragraph);
  }

  const blockCount = body.children.length;
  return { html: body.innerHTML, blockCount };
}
