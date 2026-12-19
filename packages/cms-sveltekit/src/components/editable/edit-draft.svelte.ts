import { getContext, setContext, untrack } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import type { BlockDefinition } from '@carlinacms/core/cms-registry';
import type {
  HeroVariant,
  PageContent,
  SiteLocale
} from '@carlinacms/core/content-types';
import type {
  EditableCollectionFieldDefinition,
  EditableCollectionItemFieldDefinition,
  EditableSurfaceDefinition,
  StructuredCollectionItem,
  StructuredContentPayload
} from '@carlinacms/core/editable-surfaces';
import {
  pageEditorFieldEnabled,
  type PageEditorFieldId,
  type ResolvedPageEditorProfile
} from '@carlinacms/core/page-editor-profile';
import {
  cloneStructuredContent,
  editableFieldRoleWritable,
  editableFieldWritable,
  structuredCollectionItems,
  structuredEditorValue,
  structuredVisibilityPath,
  updateStructuredEditorValue,
  updateStructuredVisibility,
  type StructuredEditorRole
} from '@carlinacms/sveltekit/editor/structured-surfaces';
import {
  issueFieldLabel,
  issuePathWithin,
  noEditorIssues,
  structuredFieldAnchor,
  structuredSurfaceAnchor,
  withFieldLabel,
  type EditorIssues
} from '@carlinacms/sveltekit/editor/editor-issues';
import {
  translateInterfaceText,
  type InterfaceTextKey,
  type TextParams
} from '@carlinacms/sveltekit/i18n/interface-text';
import {
  serverCode,
  serverTextParts,
  translateDefaultLabel,
  translateServerText
} from '@carlinacms/sveltekit/i18n/server-text';
import { currentInterfaceLanguage } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
import type { EditableAddress, EditablePageField } from './context';
import { editingText } from './editing.text';

/**
 * The draft an in-place editor changes: the page's own fields and its
 * structured content. Controls resolve a primitive's address against the
 * page editor profile and the declared surfaces, read and write the value,
 * and register the field so the shell can list the declared fields that the
 * page does not show.
 */

export interface HeroDraft {
  mediaId: string | null;
  src?: string;
  variant: HeroVariant;
  alt: string;
  decorative: boolean;
  focalX: number;
  focalY: number;
}

/** The page's search and sharing fields, which no page layout shows. */
export interface PageSettingsDraft {
  seoTitle: string;
  metaDescription: string;
  excludeFromSearch: boolean;
  socialTitle: string;
  socialDescription: string;
  socialMediaId: string | null;
  socialSrc?: string;
  socialImageAlt: string;
}

/** The save's field names the search and sharing panels answer for. */
export const pageSettingsKeys = [
  'seoTitle',
  'metaDescription',
  'excludeFromSearch',
  'socialTitle',
  'socialDescription',
  'socialMediaId',
  'socialImageAlt'
] as const;

interface FieldBase {
  /** Names the field in the interface. */
  readonly label: string;
  /** `data-editor-field` value, so the issue summary can focus the field. */
  readonly anchor: string;
  readonly writable: boolean;
  /** Identifies the declared field, whichever item it is shown for. */
  readonly key: string;
}

export interface PageEditableField extends FieldBase {
  readonly kind: 'page';
  readonly field: EditablePageField;
}

export interface SurfaceEditableField extends FieldBase {
  readonly kind: 'surface';
  readonly surface: EditableSurfaceDefinition;
  readonly definition: EditableCollectionItemFieldDefinition;
  readonly collection?: EditableCollectionFieldDefinition;
  readonly itemId?: string;
}

export interface CollectionEditableField extends FieldBase {
  readonly kind: 'collection';
  readonly surface: EditableSurfaceDefinition;
  readonly definition: EditableCollectionFieldDefinition;
}

export type EditableField =
  PageEditableField | SurfaceEditableField | CollectionEditableField;

const pageFields: Readonly<
  Record<
    EditablePageField,
    {
      labelKey: InterfaceTextKey<typeof editingText>;
      anchor: string;
      issueKeys: readonly string[];
    }
  >
> = {
  heading: { labelKey: 'pageHeading', anchor: 'h1', issueKeys: ['h1'] },
  introduction: {
    labelKey: 'introduction',
    anchor: 'introduction',
    issueKeys: ['introduction']
  },
  eyebrow: {
    labelKey: 'labelAboveHeading',
    anchor: 'eyebrow',
    issueKeys: ['eyebrow']
  },
  body: {
    labelKey: 'pageContent',
    anchor: 'bodyHtml',
    issueKeys: ['bodyHtml']
  },
  hero: {
    labelKey: 'heroImage',
    anchor: 'heroAlt',
    issueKeys: ['heroMediaId', 'heroAlt', 'heroVariant']
  }
};

const editingMessage = (
  key: InterfaceTextKey<typeof editingText>,
  params?: TextParams
) =>
  translateInterfaceText(editingText, currentInterfaceLanguage(), key, params);

export const editablePageFields = Object.keys(
  pageFields
) as EditablePageField[];

const isPageField = (field: string): field is EditablePageField =>
  Object.hasOwn(pageFields, field);

export const pageFieldKey = (field: EditablePageField) => `page:${field}`;
export const surfaceFieldKey = (
  surfaceId: string,
  path: string,
  collection?: string
) => `${surfaceId}:${collection ? `${collection}[].` : ''}${path}`;

/** Placement key for a collection's add control placed by the site. */
export const collectionAddKey = (key: string) => `add:${key}`;

export interface EditDraftOptions {
  page: PageContent;
  surfaces: readonly EditableSurfaceDefinition[];
  profile: ResolvedPageEditorProfile;
  role: StructuredEditorRole;
  locale: string;
  sourceLocale: string;
  locales: readonly SiteLocale[];
  /** Called after every change, to schedule the autosave. */
  changed: () => void;
  /** The latest refused save's issues. */
  issues: () => EditorIssues;
  /** A legacy managed block in the body, kept as the page editor keeps it. */
  managedBlock?: { kind: string; label: string; description?: string };
  managedBlockRenderer?: (
    block: { kind: string; label: string },
    target: HTMLElement
  ) => void | (() => void);
  /** The site's data blocks, which the body's palette offers. */
  dataBlocks?: readonly BlockDefinition[];
}

/**
 * A short notice above the toolbar: a removal that can be taken back until
 * the draft changes again, or the outcome of a step that reloaded the page.
 */
export interface UndoNotice {
  readonly id: number;
  readonly message: string;
  readonly undo?: () => void;
}

let undoNoticeId = 0;

export const heroMediaId = (hero?: string) =>
  hero?.match(/^\/media\/([^/]+)$/)?.[1] ?? null;

export class EditDraft {
  h1 = $state('');
  introduction = $state('');
  eyebrow = $state('');
  bodyHtml = $state('');
  hero = $state<HeroDraft>({
    mediaId: null,
    variant: 'split',
    alt: '',
    decorative: false,
    focalX: 50,
    focalY: 50
  });
  structured = $state<StructuredContentPayload>(cloneStructuredContent());
  settings = $state<PageSettingsDraft>({
    seoTitle: '',
    metaDescription: '',
    excludeFromSearch: false,
    socialTitle: '',
    socialDescription: '',
    socialMediaId: null,
    socialImageAlt: ''
  });
  /** The body editor's element palette, opened from the toolbar. */
  paletteOpen = $state(false);
  /**
   * The draft shown as visitors will see it: controls stop editing and the
   * editing chrome is hidden, while the editors keep their state.
   */
  previewing = $state(false);
  /** The latest removal, which can still be taken back, or a notice. */
  undoNotice = $state<UndoNotice | null>(null);
  #undoing = false;

  readonly #options: EditDraftOptions;
  readonly #placed = new SvelteMap<string, number>();
  // Bookkeeping written while an address resolves: a reactive set would
  // make that a state change inside a derived value.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- Never read reactively; it only stops repeated warnings.
  readonly #warned = new Set<string>();

  constructor(options: EditDraftOptions) {
    this.#options = options;
    const { page } = options;
    this.h1 = page.h1;
    this.introduction = page.introduction;
    this.eyebrow = page.eyebrow ?? '';
    this.bodyHtml = page.bodyHtml;
    this.hero = {
      mediaId: heroMediaId(page.hero),
      src: page.hero,
      variant: page.heroVariant === 'overlay' ? 'overlay' : 'split',
      alt: page.heroAlt ?? '',
      decorative: Boolean(page.heroDecorative),
      focalX: page.heroFocalX ?? 50,
      focalY: page.heroFocalY ?? 50
    };
    this.structured = cloneStructuredContent(page.structuredContent);
    const socialMediaId =
      page.seo.socialMediaId ??
      page.seo.socialImage?.match(/^\/media\/([^/]+)\//)?.[1] ??
      null;
    this.settings = {
      seoTitle: page.seo.title ?? '',
      metaDescription: page.seo.description ?? '',
      excludeFromSearch: Boolean(page.seo.excludeFromSearch),
      socialTitle: page.seo.socialTitle ?? '',
      socialDescription: page.seo.socialDescription ?? '',
      socialMediaId,
      socialSrc: socialMediaId ? page.seo.socialImage : undefined,
      socialImageAlt: page.seo.socialImageAlt ?? ''
    };
  }

  get page() {
    return this.#options.page;
  }
  get role() {
    return this.#options.role;
  }
  get locale() {
    return this.#options.locale;
  }
  get sourceLocale() {
    return this.#options.sourceLocale;
  }
  get locales() {
    return this.#options.locales;
  }
  get managedBlock() {
    return this.#options.managedBlock;
  }
  get managedBlockRenderer() {
    return this.#options.managedBlockRenderer;
  }
  get dataBlocks() {
    return this.#options.dataBlocks;
  }
  /** The block kinds the body allows, from the page kind's profile. */
  get allowedBlocks() {
    return this.#options.profile.allowedBlocks;
  }

  enabled(field: PageEditorFieldId) {
    return pageEditorFieldEnabled(this.#options.profile, field, 'frontend');
  }

  /** Surfaces editable on this page; none when the profile hides them. */
  get surfaces(): readonly EditableSurfaceDefinition[] {
    return this.enabled('structuredContent') ? this.#options.surfaces : [];
  }

  /**
   * Tells the site's developer, once per address, why a primitive shows its
   * value without making it editable.
   */
  #unresolved(
    address: EditableAddress,
    reason: string,
    key = `${address.surface ?? 'page'}:${address.item?.collection ?? ''}:${address.field}`
  ): undefined {
    // The server renders the edit view on every request; the browser is
    // where a developer reads it.
    if (typeof window === 'undefined' || this.#warned.has(key))
      return undefined;
    this.#warned.add(key);
    console.warn(
      `CarlinaCMS editing: "${address.field}" is shown but not editable: ${reason}`
    );
    return undefined;
  }

  resolve(address: EditableAddress): EditableField | undefined {
    if (!address.surface) {
      if (!isPageField(address.field))
        return this.#unresolved(
          address,
          `a page field is one of ${editablePageFields.join(', ')}.`
        );
      const meta = pageFields[address.field];
      return {
        kind: 'page',
        field: address.field,
        label: editingMessage(meta.labelKey),
        anchor: meta.anchor,
        writable: this.enabled(address.field),
        key: pageFieldKey(address.field)
      };
    }
    const surface = this.surfaces.find((entry) => entry.id === address.surface);
    if (!surface) {
      // A profile that hides structured content hides every surface.
      if (!this.enabled('structuredContent')) return undefined;
      return this.#unresolved(
        address,
        `no surface "${address.surface}" applies to this page.`,
        `surface:${address.surface}`
      );
    }
    if (address.item) {
      const collection = surface.fields.find(
        (field): field is EditableCollectionFieldDefinition =>
          field.kind === 'collection' && field.path === address.item?.collection
      );
      const definition = collection?.fields.find(
        (field) => field.path === address.field
      );
      // A list-level field used inside an item, such as a count drawn on
      // each slide, addresses the surface.
      if (
        !definition &&
        surface.fields.some((field) => field.path === address.field)
      )
        return this.resolve({ field: address.field, surface: address.surface });
      if (!collection || !definition)
        return this.#unresolved(
          address,
          `collection "${address.item.collection}" of surface "${surface.id}" declares no such item field.`
        );
      const item = {
        collectionPath: collection.path,
        itemId: address.item.id
      };
      return {
        kind: 'surface',
        surface,
        definition,
        collection,
        itemId: address.item.id,
        label: definition.label,
        anchor: structuredFieldAnchor(surface.id, definition.path, item),
        writable: editableFieldWritable(definition, this.role),
        key: surfaceFieldKey(surface.id, definition.path, collection.path)
      };
    }
    const definition = surface.fields.find(
      (field) => field.path === address.field
    );
    if (!definition)
      return this.#unresolved(
        address,
        `surface "${surface.id}" declares no such field.` +
          (isPageField(address.field)
            ? ` To edit the page's own ${address.field} inside a surface, add \`page\` to the primitive.`
            : '')
      );
    if (definition.kind === 'collection')
      return {
        kind: 'collection',
        surface,
        definition,
        label: definition.label,
        anchor: structuredFieldAnchor(surface.id, definition.path),
        writable: editableFieldRoleWritable(definition, this.role),
        key: surfaceFieldKey(surface.id, definition.path)
      };
    return {
      kind: 'surface',
      surface,
      definition,
      label: definition.label,
      anchor: structuredFieldAnchor(surface.id, definition.path),
      writable: editableFieldWritable(definition, this.role),
      key: surfaceFieldKey(surface.id, definition.path)
    };
  }

  read(field: PageEditableField | SurfaceEditableField): unknown {
    if (field.kind === 'page') {
      if (field.field === 'heading') return this.h1;
      if (field.field === 'introduction') return this.introduction;
      if (field.field === 'eyebrow') return this.eyebrow;
      if (field.field === 'body') return this.bodyHtml;
      return this.hero;
    }
    return structuredEditorValue(
      this.structured,
      field.surface.id,
      field.definition.path,
      field.collection && field.itemId
        ? { collectionPath: field.collection.path, itemId: field.itemId }
        : undefined
    );
  }

  write(field: PageEditableField | SurfaceEditableField, value: unknown) {
    if (!field.writable) return;
    if (field.kind === 'page') {
      if (field.field === 'heading') this.h1 = String(value);
      else if (field.field === 'introduction')
        this.introduction = String(value);
      else if (field.field === 'eyebrow') this.eyebrow = String(value);
      else if (field.field === 'body') this.bodyHtml = String(value);
      else this.hero = { ...this.hero, ...(value as Partial<HeroDraft>) };
    } else {
      this.structured = updateStructuredEditorValue(
        this.structured,
        field.surface,
        field.definition,
        value,
        field.collection && field.itemId
          ? { collection: field.collection, itemId: field.itemId }
          : undefined
      );
    }
    this.#changed();
  }

  items(field: CollectionEditableField): StructuredCollectionItem[] {
    return structuredCollectionItems(
      this.structured,
      field.surface.id,
      field.definition.path
    );
  }

  /** Replaces the structured content after a collection change. */
  replaceStructured(next: StructuredContentPayload) {
    this.structured = next;
    this.#changed();
  }

  /** Applies a collection change; a removed item can be taken back. */
  changeCollection(
    next: StructuredContentPayload,
    change?: { removed?: string }
  ) {
    const previous = cloneStructuredContent(this.structured);
    this.replaceStructured(next);
    const removed = change?.removed;
    if (removed)
      this.offerUndo(editingMessage('removed', { label: removed }), () =>
        this.replaceStructured(previous)
      );
  }

  /** Every change ends the chance to undo an earlier removal. */
  #changed() {
    if (!this.#undoing) this.undoNotice = null;
    this.#options.changed();
  }

  /** Whether the profile lets this editor change search and sharing. */
  get settingsEnabled() {
    return this.enabled('seo');
  }

  /**
   * Whether this editor changed the shared image. From then on every save
   * sends it; before, the server keeps the image it has, which a page
   * loaded without the image's id cannot otherwise do.
   */
  socialImageChanged = $state(false);

  /** Changes search and sharing fields; nothing changes in a preview. */
  changeSettings(change: Partial<PageSettingsDraft>) {
    if (this.previewing || !this.settingsEnabled) return;
    if ('socialMediaId' in change) this.socialImageChanged = true;
    this.settings = { ...this.settings, ...change };
    this.#changed();
  }

  /** Removes the shared image; the removal can be taken back. */
  removeSocialImage() {
    const previous = {
      socialMediaId: this.settings.socialMediaId,
      socialSrc: this.settings.socialSrc
    };
    this.changeSettings({ socialMediaId: null, socialSrc: undefined });
    this.offerUndo(editingMessage('sharedImageRemoved'), () =>
      this.changeSettings(previous)
    );
  }

  /** The latest refused save's messages for one of the save's fields. */
  issuesAt(key: string): string[] {
    const issues = this.#options.issues() ?? noEditorIssues;
    const coded = issues.codedFields[key] ?? [];
    if (coded.length)
      return coded.map((issue) =>
        translateServerText(
          withFieldLabel(issue, (code, label) =>
            translateDefaultLabel(code, label, currentInterfaceLanguage())
          ),
          currentInterfaceLanguage()
        )
      );
    return [...(issues.fields[key] ?? [])];
  }

  /** Shows a notice with nothing to take back. */
  announce(message: string) {
    this.undoNotice = { id: (undoNoticeId += 1), message };
  }

  /**
   * Offers to take back a removal that has just been made. Call it after
   * the removal itself, which would otherwise end the offer.
   */
  offerUndo(message: string, undo: () => void) {
    this.undoNotice = {
      id: (undoNoticeId += 1),
      message,
      undo: () => {
        this.undoNotice = null;
        this.#undoing = true;
        try {
          undo();
        } finally {
          this.#undoing = false;
        }
      }
    };
  }

  #visibilityPath(field: SurfaceEditableField | CollectionEditableField) {
    return structuredVisibilityPath(
      field.definition.path,
      field.kind === 'surface' && field.collection && field.itemId
        ? { collectionPath: field.collection.path, itemId: field.itemId }
        : undefined
    );
  }

  visible(field: SurfaceEditableField | CollectionEditableField) {
    return (
      this.structured.surfaces[field.surface.id]?.visibility?.[
        this.#visibilityPath(field)
      ] !== false
    );
  }

  /** Whether an editor may hide or show this field. */
  canToggle(field: SurfaceEditableField | CollectionEditableField) {
    return (
      field.definition.capabilities.visibility &&
      editableFieldRoleWritable(field.definition, this.role)
    );
  }

  setVisible(
    field: SurfaceEditableField | CollectionEditableField,
    visible: boolean
  ) {
    if (!this.canToggle(field)) return;
    this.replaceStructured(
      updateStructuredVisibility(
        this.structured,
        field.surface,
        this.#visibilityPath(field),
        visible
      )
    );
  }

  /** The messages from the latest refused save that belong to this field. */
  issues(field: EditableField): string[] {
    const issues = this.#options.issues() ?? noEditorIssues;
    if (field.kind === 'page') {
      const coded = pageFields[field.field].issueKeys.flatMap(
        (key) => issues.codedFields[key] ?? []
      );
      if (coded.length)
        return coded.map((issue) =>
          translateServerText(
            withFieldLabel(issue, (code, label) =>
              translateDefaultLabel(code, label, currentInterfaceLanguage())
            ),
            currentInterfaceLanguage()
          )
        );
      return pageFields[field.field].issueKeys.flatMap(
        (key) => issues.fields[key] ?? []
      );
    }
    return issues.structured
      .filter((issue) => issuePathWithin(issue.path, field.anchor))
      .map((issue) => {
        const params = serverTextParts(issue).params;
        // The message names the field, or the collection item or item field
        // it concerns, as the editor shows it.
        const label = issueFieldLabel(
          issue.path,
          field.anchor,
          field.kind === 'collection'
            ? {
                label: field.label,
                itemLabel: field.definition.itemLabel,
                itemFields: field.definition.fields
              }
            : { label: field.label }
        );
        return translateServerText(
          {
            message: issue.message,
            code: serverCode('content', issue.code),
            params:
              label && params?.label !== undefined
                ? { ...params, label }
                : params
          },
          currentInterfaceLanguage()
        );
      });
  }

  /** Records that a primitive shows this field; returns the release. */
  place(key: string) {
    // Controls call this from an effect, which must not depend on the count
    // it changes.
    untrack(() => this.#placed.set(key, (this.#placed.get(key) ?? 0) + 1));
    return () =>
      untrack(() => {
        const count = (this.#placed.get(key) ?? 1) - 1;
        if (count > 0) this.#placed.set(key, count);
        else this.#placed.delete(key);
      });
  }

  placed(key: string) {
    return this.#placed.has(key);
  }

  /** Declared fields that no primitive on the page shows. */
  unplaced(): UnplacedFields {
    const page = editablePageFields.filter(
      (field) => this.enabled(field) && !this.placed(pageFieldKey(field))
    );
    const surfaces = this.surfaces
      .map((surface) => {
        const fields = surface.fields.filter(
          (field) => !this.placed(surfaceFieldKey(surface.id, field.path))
        );
        const itemFields = surface.fields
          .filter(
            (field): field is EditableCollectionFieldDefinition =>
              field.kind === 'collection' &&
              this.placed(surfaceFieldKey(surface.id, field.path))
          )
          .map((collection) => ({
            collection,
            fields: collection.fields.filter(
              (field) =>
                !this.placed(
                  surfaceFieldKey(surface.id, field.path, collection.path)
                )
            )
          }))
          .filter((entry) => entry.fields.length > 0);
        return { surface, fields, itemFields };
      })
      .filter((entry) => entry.fields.length || entry.itemFields.length);
    const settings = this.settingsEnabled;
    const anchors = [
      ...page.map((field) => pageFields[field].anchor),
      ...surfaces.map((entry) => structuredSurfaceAnchor(entry.surface.id)),
      ...(settings ? pageSettingsKeys : [])
    ];
    const count =
      (settings ? 2 : 0) +
      page.length +
      surfaces.reduce(
        (total, entry) =>
          total +
          entry.fields.length +
          entry.itemFields.reduce((sum, item) => sum + item.fields.length, 0),
        0
      );
    return { page, surfaces, settings, anchors, count };
  }
}

export interface UnplacedFields {
  readonly page: readonly EditablePageField[];
  readonly surfaces: readonly {
    readonly surface: EditableSurfaceDefinition;
    readonly fields: readonly EditableSurfaceDefinition['fields'][number][];
    readonly itemFields: readonly {
      readonly collection: EditableCollectionFieldDefinition;
      readonly fields: readonly EditableCollectionItemFieldDefinition[];
    }[];
  }[];
  /** Search and sharing, which no layout shows, when the profile allows them. */
  readonly settings: boolean;
  /** Issue anchors these fields answer for. */
  readonly anchors: readonly string[];
  readonly count: number;
}

const draftKey = Symbol.for('carlinacms.editable.draft');
const panelKey = Symbol.for('carlinacms.editable.panel');

/** Marks controls inside the field panel, which do not place their field. */
export const markFieldPanel = () => setContext(panelKey, true);
export const insideFieldPanel = () => getContext<boolean>(panelKey) === true;

export const provideEditDraft = (draft: EditDraft) =>
  setContext(draftKey, draft);

export const useEditDraft = () => {
  const draft = getContext<EditDraft | undefined>(draftKey);
  if (!draft) throw new Error('An edit control needs an EditShell around it.');
  return draft;
};
