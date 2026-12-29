import type { StructuredContentValidationIssue } from '@carlinacms/core/editable-surfaces';
import type { TextParams } from '@carlinacms/sveltekit/i18n/interface-text';
import {
  serverCode,
  serverTextParts
} from '@carlinacms/sveltekit/i18n/server-text';

/**
 * Reads a refused page save into issues an editor can place: messages for a
 * page field, structured-content issues for the surface editor, and a summary
 * in which every entry names the field it belongs to when there is one.
 */

export type EditorIssueSide = 'source' | 'target';

export interface EditorIssue {
  readonly message: string;
  /** A page field key such as `h1`, or a structured-content issue path. */
  readonly target?: string;
  /** In a page pair, the page the issue belongs to. */
  readonly side?: EditorIssueSide;
  /**
   * The server's stable code for the message, qualified with its domain
   * (for example `content.field_too_long`), when the response sent one.
   * Display translates by it and falls back to `message` otherwise.
   */
  readonly code?: string;
  /** Values for the translated message's placeholders. */
  readonly params?: TextParams;
}

export interface EditorIssues {
  /** Messages for page fields, keyed like the page draft schema. */
  readonly fields: Readonly<Record<string, readonly string[]>>;
  /**
   * The same field messages with codes, parallel to `fields` for readers
   * that show them in the interface language. A field with no coded entry
   * here keeps showing its plain string from `fields`.
   */
  readonly codedFields: Readonly<Record<string, readonly EditorIssue[]>>;
  readonly structured: readonly StructuredContentValidationIssue[];
  /** Everything that refused the save, in page order where it is known. */
  readonly blockers: readonly EditorIssue[];
  /** Publication suggestions that did not block. */
  readonly warnings: readonly string[];
  /** `warnings` with codes, parallel to the strings. */
  readonly codedWarnings: readonly EditorIssue[];
}

export const noEditorIssues: EditorIssues = Object.freeze({
  fields: Object.freeze({}),
  codedFields: Object.freeze({}),
  structured: Object.freeze([]),
  blockers: Object.freeze([]),
  warnings: Object.freeze([]),
  codedWarnings: Object.freeze([])
});

/**
 * Display copy of a coded issue whose `field` param is a raw page-field
 * key: the label value becomes the translated engine-default label for
 * that key, while an unchanged or site-specific label stands as stamped.
 */
export function withFieldLabel(
  issue: EditorIssue,
  defaultLabel: (code: string, label: string) => string
): EditorIssue {
  const field = issue.params?.field;
  const label = issue.params?.label;
  if (typeof field !== 'string' || typeof label !== 'string') return issue;
  const translated = defaultLabel(`page.field.${field}`, label);
  if (translated === label) return issue;
  return { ...issue, params: { ...issue.params, label: translated } };
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter(
        (item): item is string => typeof item === 'string' && !!item.trim()
      )
    : [];

const fieldMessages = (value: unknown): Record<string, string[]> =>
  Object.fromEntries(
    Object.entries(record(value) ?? {})
      .map(([key, messages]) => [key, strings(messages)] as const)
      .filter(([, messages]) => messages.length)
  );

/** One wire message in coded form, or undefined when it carries no text. */
const codedMessage = (value: unknown): EditorIssue | undefined => {
  const entry = record(value);
  if (typeof entry?.message !== 'string' || !entry.message.trim())
    return undefined;
  const code =
    typeof entry.code === 'string' && entry.code.trim()
      ? entry.code
      : undefined;
  const params = serverTextParts(entry).params;
  return {
    message: entry.message,
    ...(code ? { code } : {}),
    ...(params ? { params } : {})
  };
};

const codedMessages = (value: unknown): EditorIssue[] =>
  Array.isArray(value)
    ? value.flatMap((entry) => {
        const coded = codedMessage(entry);
        return coded ? [coded] : [];
      })
    : [];

/**
 * What a save took out of the page, or would take out if it was refused:
 * one entry per block, and for a page pair the page the block is on.
 */
export function removedMarkupFromResponse(body: unknown): EditorIssue[] {
  const removed = record(body)?.removedMarkup;
  const pair = record(removed);
  if (!pair) return codedMessages(removed);
  return (['source', 'target'] as const).flatMap((side) =>
    codedMessages(pair[side]).map((issue) => ({ ...issue, side }))
  );
}

const codedFieldMessages = (value: unknown): Record<string, EditorIssue[]> =>
  Object.fromEntries(
    Object.entries(record(value) ?? {})
      .map(
        ([key, messages]) =>
          [
            key,
            codedMessages(messages).map((issue) => ({ ...issue, target: key }))
          ] as const
      )
      .filter(([, messages]) => messages.length)
  );

const codedKey = (issue: EditorIssue): string =>
  `${issue.code ?? ''}\u0000${issue.message}\u0000${JSON.stringify(issue.params ?? {})}`;

const isStructuredIssue = (
  value: unknown
): value is StructuredContentValidationIssue => {
  const issue = record(value);
  return (
    typeof issue?.path === 'string' &&
    typeof issue.message === 'string' &&
    (issue.severity === 'error' || issue.severity === 'warning')
  );
};

/**
 * Issues from a page writer's response body. Pass `side` to read one page of
 * a page-pair response, whose bodies hold `source` and `target` halves.
 */
export function editorIssuesFromResponse(
  body: unknown,
  side?: EditorIssueSide
): EditorIssues {
  const response = record(body);
  if (!response) return noEditorIssues;
  const pick = (value: unknown) => (side ? record(value)?.[side] : value);
  const draftFields = fieldMessages(pick(response.fieldErrors));
  const draftCodedFields = codedFieldMessages(pick(response.codedFieldErrors));
  const validation = record(pick(response.validation));
  const publishFields = fieldMessages(validation?.fieldErrors);
  const publishCodedFields = codedFieldMessages(validation?.codedFieldErrors);
  const publishCodedErrors = codedMessages(validation?.codedErrors);
  const publishCodedWarnings = codedMessages(validation?.codedWarnings);
  const rawStructured = pick(response.structuredContentIssues);
  const structured = Array.isArray(rawStructured)
    ? rawStructured.filter(isStructuredIssue)
    : [];

  const fields: Record<string, string[]> = {};
  for (const messages of [draftFields, publishFields]) {
    for (const [key, list] of Object.entries(messages))
      fields[key] = [...new Set([...(fields[key] ?? []), ...list])];
  }

  const codedFields: Record<string, EditorIssue[]> = {};
  for (const source of [draftCodedFields, publishCodedFields]) {
    for (const [key, list] of Object.entries(source)) {
      const merged = codedFields[key] ?? [];
      const seen = new Set(merged.map(codedKey));
      codedFields[key] = [
        ...merged,
        ...list.filter((issue) => !seen.has(codedKey(issue)))
      ];
    }
  }

  const blockers: EditorIssue[] = [];
  const seen = new Set<string>();
  const add = (
    message: string,
    target?: string,
    code?: string,
    params?: TextParams
  ) => {
    const key = `${target ?? ''}\u0000${code ?? ''}\u0000${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    blockers.push({
      message,
      ...(target ? { target } : {}),
      ...(side ? { side } : {}),
      ...(code ? { code } : {}),
      ...(params ? { params } : {})
    });
  };
  for (const [key, list] of Object.entries(draftFields)) {
    const coded = draftCodedFields[key];
    if (coded?.length) {
      for (const issue of coded)
        add(issue.message, key, issue.code, issue.params);
    } else {
      for (const message of list) add(message, key);
    }
  }
  for (const [key, list] of Object.entries(draftCodedFields)) {
    if (draftFields[key]) continue;
    for (const issue of list) add(issue.message, key, issue.code, issue.params);
  }
  const usedCodedErrors = new Set<number>();
  const codedForMessage = (message: string): EditorIssue | undefined => {
    const index = publishCodedErrors.findIndex(
      (issue, position) =>
        !usedCodedErrors.has(position) && issue.message === message
    );
    if (index < 0) return undefined;
    usedCodedErrors.add(index);
    return publishCodedErrors[index];
  };
  for (const message of strings(validation?.errors)) {
    const coded = codedForMessage(message);
    add(
      message,
      Object.keys(publishFields).find((key) =>
        publishFields[key].includes(message)
      ),
      coded?.code,
      coded?.params
    );
  }
  publishCodedErrors.forEach((issue, position) => {
    if (usedCodedErrors.has(position)) return;
    const target =
      issue.target ??
      Object.keys(publishCodedFields).find((key) =>
        publishCodedFields[key].some(
          (entry) =>
            entry.code === issue.code && entry.message === issue.message
        )
      );
    add(issue.message, target, issue.code, issue.params);
  });
  for (const issue of structured)
    if (issue.severity === 'error')
      add(
        issue.message,
        issue.path,
        serverCode(
          'content',
          typeof issue.code === 'string' ? issue.code : undefined
        ),
        serverTextParts(issue).params
      );

  return {
    fields,
    codedFields,
    structured,
    blockers,
    warnings: strings(validation?.warnings),
    codedWarnings: publishCodedWarnings
  };
}

/** Both sets of issues, without repeating an entry. */
export function mergeEditorIssues(
  first: EditorIssues,
  second: EditorIssues
): EditorIssues {
  if (first === noEditorIssues) return second;
  if (second === noEditorIssues) return first;
  const fields: Record<string, string[]> = {};
  for (const source of [first.fields, second.fields])
    for (const [key, list] of Object.entries(source))
      fields[key] = [...new Set([...(fields[key] ?? []), ...list])];
  const structuredKey = (issue: StructuredContentValidationIssue) =>
    `${issue.path}\u0000${issue.code}\u0000${issue.message}`;
  const structuredSeen = new Set(first.structured.map(structuredKey));
  const blockerKey = (issue: EditorIssue) =>
    `${issue.side ?? ''}\u0000${issue.target ?? ''}\u0000${issue.code ?? ''}\u0000${issue.message}`;
  const blockerSeen = new Set(first.blockers.map(blockerKey));
  const codedFields: Record<string, EditorIssue[]> = {};
  for (const source of [first.codedFields, second.codedFields]) {
    for (const [key, list] of Object.entries(source)) {
      const merged = codedFields[key] ?? [];
      const seen = new Set(merged.map(codedKey));
      codedFields[key] = [
        ...merged,
        ...list.filter((issue) => !seen.has(codedKey(issue)))
      ];
    }
  }
  const warningSeen = new Set(first.codedWarnings.map(codedKey));
  return {
    fields,
    codedFields,
    structured: [
      ...first.structured,
      ...second.structured.filter(
        (issue) => !structuredSeen.has(structuredKey(issue))
      )
    ],
    blockers: [
      ...first.blockers,
      ...second.blockers.filter((issue) => !blockerSeen.has(blockerKey(issue)))
    ],
    warnings: [...new Set([...first.warnings, ...second.warnings])],
    codedWarnings: [
      ...first.codedWarnings,
      ...second.codedWarnings.filter(
        (issue) => !warningSeen.has(codedKey(issue))
      )
    ]
  };
}

/**
 * The blockers of a refused page-pair save, each labelled with its page.
 * Pair editors list them; they do not yet place them beside a field.
 */
export function pairEditorIssues(body: unknown): EditorIssues {
  const source = editorIssuesFromResponse(body, 'source');
  const target = editorIssuesFromResponse(body, 'target');
  return {
    ...noEditorIssues,
    blockers: [...source.blockers, ...target.blockers]
  };
}

/**
 * A refused save split by what resolves each issue. Field errors from the
 * draft schema are resolved by the next accepted save. Publication checks, and
 * structured content checked for publishing, are checked again only by the
 * next publish attempt, so a draft save must not clear them. `publish` is null
 * when the refusal holds no publication issues: earlier blockers that this
 * attempt did not reach stay as they were.
 */
export function refusalIssues(
  body: unknown,
  publishing: boolean,
  pair = false
): { draft: EditorIssues; publish: EditorIssues | null } {
  const response = record(body) ?? {};
  const read = (part: Record<string, unknown>) => {
    const issues = pair
      ? pairEditorIssues(part)
      : editorIssuesFromResponse(part);
    return issues.blockers.length ||
      issues.structured.length ||
      issues.warnings.length ||
      issues.codedWarnings.length ||
      Object.keys(issues.fields).length ||
      Object.keys(issues.codedFields).length
      ? issues
      : noEditorIssues;
  };
  const draft = read({
    fieldErrors: response.fieldErrors,
    codedFieldErrors: response.codedFieldErrors,
    ...(publishing
      ? {}
      : { structuredContentIssues: response.structuredContentIssues })
  });
  const publishPart = {
    validation: response.validation,
    structuredContentIssues: response.structuredContentIssues
  };
  const hasPublicationIssues =
    publishing &&
    (response.validation !== undefined ||
      response.structuredContentIssues !== undefined);
  return {
    draft,
    publish: hasPublicationIssues ? read(publishPart) : null
  };
}

/** The issue path prefix for one editable surface. */
export const structuredSurfaceAnchor = (surfaceId: string) =>
  `structuredContent.surfaces.${surfaceId}`;

/**
 * The issue path prefix for one structured field, or for a field of one item
 * in a collection. It matches the paths structured validation reports.
 */
export const structuredFieldAnchor = (
  surfaceId: string,
  fieldPath: string,
  item?: { collectionPath: string; itemId: string }
) =>
  item
    ? `${structuredSurfaceAnchor(surfaceId)}.values.${item.collectionPath}[${item.itemId}].${fieldPath}`
    : `${structuredSurfaceAnchor(surfaceId)}.values.${fieldPath}`;

/** How the editor names a field, and a collection field's items. */
export interface IssueFieldWording {
  readonly label: string;
  readonly itemLabel?: string;
  readonly itemFields?: readonly {
    readonly path: string;
    readonly label: string;
  }[];
}

/**
 * The label an issue placed at `anchor` names, in the editor's wording: the
 * field's own label for an issue on the field or one of its parts, and for an
 * issue on one of a collection's items (`anchor[…]`) that item field's label,
 * or the item label when the issue concerns the item itself.
 */
export function issueFieldLabel(
  path: string,
  anchor: string,
  wording: IssueFieldWording
): string | undefined {
  if (path === anchor || path.startsWith(`${anchor}.`)) return wording.label;
  if (!path.startsWith(`${anchor}[`)) return undefined;
  const item = /^\[[^\]]*\](?:\.(.+))?$/u.exec(path.slice(anchor.length));
  if (!item) return undefined;
  const child = item[1];
  const field = child
    ? wording.itemFields?.find(
        (candidate) =>
          child === candidate.path || child.startsWith(`${candidate.path}.`)
      )
    : undefined;
  return field?.label ?? wording.itemLabel;
}

/** Whether an issue path is the anchor itself or lies inside it. */
export const issuePathWithin = (path: string, anchor: string) =>
  path === anchor ||
  path.startsWith(`${anchor}.`) ||
  path.startsWith(`${anchor}[`);

/**
 * Places each issue at the most specific anchor that contains its path, and
 * returns the issues no anchor contains.
 */
export function placeIssues<T extends { readonly path: string }>(
  issues: readonly T[],
  anchors: Iterable<string>
): { placed: Map<string, T[]>; unplaced: T[] } {
  const ordered = [...new Set(anchors)].sort((a, b) => b.length - a.length);
  const placed = new Map<string, T[]>();
  const unplaced: T[] = [];
  for (const issue of issues) {
    const anchor = ordered.find((candidate) =>
      issuePathWithin(issue.path, candidate)
    );
    if (anchor === undefined) unplaced.push(issue);
    else placed.set(anchor, [...(placed.get(anchor) ?? []), issue]);
  }
  return { placed, unplaced };
}

const focusableSelector = [
  'input:not([type="hidden"]):not([disabled])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  '[contenteditable]:not([contenteditable="false"])',
  'button:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(', ');

// Where an editor types the value, ahead of toolbar and picker buttons.
const textEntrySelector = [
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]):not([type="submit"]):not([type="reset"])',
  'select:not([disabled])',
  '[contenteditable]:not([contenteditable="false"])'
].join(', ');

/**
 * Moves focus to the field an issue belongs to: the element inside `root`
 * whose `data-editor-field` is the most specific anchor containing the
 * target. Focus goes to a control marked invalid, else to where the value is
 * typed, else to the first focusable control. Returns false when the field is
 * not on screen.
 */
export function focusEditorField(root: ParentNode, target: string): boolean {
  let field: HTMLElement | undefined;
  for (const element of root.querySelectorAll<HTMLElement>(
    '[data-editor-field]'
  )) {
    const anchor = element.dataset.editorField;
    if (!anchor || !issuePathWithin(target, anchor)) continue;
    if (!field || anchor.length > (field.dataset.editorField ?? '').length)
      field = element;
  }
  if (!field) return false;
  const control = field.matches(focusableSelector)
    ? field
    : (field.querySelector<HTMLElement>(
        `[aria-invalid="true"]:is(${focusableSelector})`
      ) ??
      field.querySelector<HTMLElement>(textEntrySelector) ??
      field.querySelector<HTMLElement>(focusableSelector));
  const destination = control ?? field;
  if (!control && !field.hasAttribute('tabindex')) field.tabIndex = -1;
  field.scrollIntoView?.({ block: 'center' });
  destination.focus({ preventScroll: true });
  return true;
}
