export type RichTextMediaKind = 'any' | 'image' | 'video' | 'captions';

export type RichTextMediaRole =
  | 'link'
  | 'image'
  | 'video'
  | 'video-source'
  | 'video-poster'
  | 'captions-track';

export interface RichTextMediaReference {
  mediaId: string;
  kind: RichTextMediaKind;
  role: RichTextMediaRole;
}

type MediaAssetIdentity = {
  id: string;
  mimeType: string;
};

const localMediaId = (value: string | undefined) =>
  value?.match(/^\/media\/([^/?#]+)(?:[/?#]|$)/)?.[1];

const attribute = (attributes: string, name: string) => {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(
    `(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    'i'
  ).exec(attributes);
  return match?.[1] ?? match?.[2];
};

const pushReference = (
  target: RichTextMediaReference[],
  value: string | undefined,
  kind: RichTextMediaKind,
  role: RichTextMediaRole
) => {
  const mediaId = localMediaId(value);
  if (mediaId) target.push({ mediaId, kind, role });
};

/**
 * Extracts every local media dependency from sanitized rich text, including
 * video posters and WebVTT sources that generic src/href matching can miss.
 */
export function richTextMediaReferences(
  html: string
): RichTextMediaReference[] {
  const references: RichTextMediaReference[] = [];
  for (const match of html.matchAll(
    /<(a|img|video|source|track)\b([^>]*)>/gi
  )) {
    const tag = match[1].toLowerCase();
    const attributes = match[2];
    if (tag === 'img') {
      pushReference(references, attribute(attributes, 'src'), 'image', 'image');
    } else if (tag === 'video') {
      pushReference(references, attribute(attributes, 'src'), 'video', 'video');
      pushReference(
        references,
        attribute(attributes, 'poster'),
        'image',
        'video-poster'
      );
    } else if (tag === 'source') {
      pushReference(
        references,
        attribute(attributes, 'src'),
        'video',
        'video-source'
      );
    } else if (tag === 'track') {
      pushReference(
        references,
        attribute(attributes, 'src'),
        'captions',
        'captions-track'
      );
    } else {
      const lightboxKind = attribute(attributes, 'data-lightbox-kind');
      pushReference(
        references,
        attribute(attributes, 'href'),
        lightboxKind === 'image' || lightboxKind === 'video'
          ? lightboxKind
          : 'any',
        'link'
      );
      pushReference(
        references,
        attribute(attributes, 'data-lightbox-captions-src'),
        'captions',
        'captions-track'
      );
    }
  }
  return references.filter(
    (reference, index, all) =>
      all.findIndex(
        (candidate) =>
          candidate.mediaId === reference.mediaId &&
          candidate.kind === reference.kind &&
          candidate.role === reference.role
      ) === index
  );
}

export function richTextMediaIds(
  references: readonly RichTextMediaReference[]
): string[] {
  return [...new Set(references.map((reference) => reference.mediaId))];
}

const supportsKind = (mimeType: string, kind: RichTextMediaKind) =>
  kind === 'any' ||
  (kind === 'image' && mimeType.startsWith('image/')) ||
  (kind === 'video' && mimeType.startsWith('video/')) ||
  (kind === 'captions' && mimeType === 'text/vtt');

const roleLabel: Record<RichTextMediaRole, string> = {
  link: 'media link',
  image: 'image',
  video: 'video',
  'video-source': 'video source',
  'video-poster': 'video poster',
  'captions-track': 'captions track'
};

export function validateRichTextMediaReferences(
  references: readonly RichTextMediaReference[],
  assets: readonly MediaAssetIdentity[]
):
  | { ok: true }
  | {
      ok: false;
      reference: RichTextMediaReference;
      message: string;
    } {
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  for (const reference of references) {
    const asset = byId.get(reference.mediaId);
    if (!asset) {
      return {
        ok: false,
        reference,
        message: `Body ${roleLabel[reference.role]} references media "${reference.mediaId}" that does not exist.`
      };
    }
    if (!supportsKind(asset.mimeType, reference.kind)) {
      return {
        ok: false,
        reference,
        message: `Body ${roleLabel[reference.role]} must reference ${reference.kind} media; "${reference.mediaId}" is ${asset.mimeType}.`
      };
    }
  }
  return { ok: true };
}
