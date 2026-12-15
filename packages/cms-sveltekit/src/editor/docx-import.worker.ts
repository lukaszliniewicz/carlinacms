/// <reference lib="webworker" />

import mammoth from 'mammoth';
import type { DocxConversion, DocxImportedImage } from './docx-import';
import { createEditorId } from './id';

const worker = self as DedicatedWorkerGlobalScope;

worker.onmessage = async (
  event: MessageEvent<{ arrayBuffer: ArrayBuffer }>
) => {
  try {
    const images: DocxImportedImage[] = [];
    const result = await mammoth.convertToHtml(
      { arrayBuffer: event.data.arrayBuffer },
      {
        externalFileAccess: false,
        ignoreEmptyParagraphs: true,
        includeEmbeddedStyleMap: false,
        styleMap: [
          "p[style-name='Title'] => p:fresh",
          "p[style-name='Subtitle'] => p:fresh",
          "p[style-name='Heading 1'] => h2:fresh",
          "p[style-name='Heading 2'] => h3:fresh",
          "p[style-name='Heading 3'] => h3:fresh",
          "p[style-name='Heading 4'] => h3:fresh",
          "p[style-name='Heading 5'] => h3:fresh",
          "p[style-name='Heading 6'] => h3:fresh",
          "p[style-name='Quote'] => blockquote > p:fresh"
        ],
        convertImage: mammoth.images.imgElement(async (image) => {
          const imported: DocxImportedImage = {
            id: createEditorId(),
            contentType: image.contentType.toLowerCase(),
            data: await image.readAsArrayBuffer()
          };
          images.push(imported);
          return { src: `docx-import:${imported.id}` };
        })
      }
    );
    const conversion: DocxConversion = {
      html: result.value,
      messages: result.messages.map((message) => message.message),
      images
    };
    worker.postMessage(
      { ok: true, conversion },
      images.map((image) => image.data)
    );
  } catch (cause) {
    // A worker has no interface language; the importing page localises
    // this failure from the code.
    worker.postMessage(
      cause instanceof Error
        ? { ok: false, message: cause.message }
        : { ok: false, code: 'docxCouldNotConvert' }
    );
  }
};

export {};
