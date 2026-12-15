import type { PageEditorFieldId } from '@carlinacms/core/page-editor-profile';
import type {
  TranslationBlockState,
  TranslationFieldState,
  TranslationReviewPolicy
} from '@carlinacms/core/content-types';
import { translateInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';
import { currentInterfaceLanguage } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
import { editorText } from './editor.text';

/** Page draft keys whose translation state must be reviewed, for the enabled page fields. */
export function requiredTranslationFieldKeys(
  enabled: (field: PageEditorFieldId) => boolean
): string[] {
  return (
    [
      ['h1', 'heading'],
      ['introduction', 'introduction'],
      ['heroVariant', 'hero'],
      ['heroAlt', 'hero'],
      ['seoTitle', 'seo'],
      ['metaDescription', 'seo'],
      ['socialTitle', 'seo'],
      ['socialDescription', 'seo'],
      ['socialImageAlt', 'seo']
    ] as const
  )
    .filter(([, field]) => enabled(field))
    .map(([key]) => key);
}

export interface TranslationReviewState {
  /** The page is a translation and its source page is loaded. */
  readonly isTranslation: boolean;
  readonly requiredFields: readonly string[];
  readonly structuredPaths: readonly string[];
  readonly fieldState: TranslationFieldState;
  /** Whether body blocks take part (the body field is enabled). */
  readonly checkBlocks: boolean;
  readonly blockState: TranslationBlockState;
  /** The source page's body; each of its block ids needs a counterpart state. */
  readonly sourceBodyHtml: string;
}

export function translationReviewPending(
  state: TranslationReviewState
): boolean {
  if (!state.isTranslation) return false;
  if (
    state.requiredFields.some(
      (key) => state.fieldState[key]?.status !== 'reviewed'
    )
  )
    return true;
  if (
    state.structuredPaths.some(
      (path) => state.fieldState[path]?.status !== 'reviewed'
    )
  )
    return true;
  if (!state.checkBlocks) return false;
  if (
    Object.values(state.blockState).some((block) => block.status !== 'reviewed')
  )
    return true;
  return [
    ...state.sourceBodyHtml.matchAll(/data-block-id=(?:"([^"]+)"|'([^']+)')/gi)
  ]
    .map((match) => match[1] ?? match[2])
    .some(
      (id) =>
        !Object.values(state.blockState).some(
          (block) => block.sourceBlockId === id
        )
    );
}

export interface PublicationReviewPrompt {
  alert(message: string): void;
  confirm(message: string): boolean;
}

/** '' publishes, 'publish_anyway' after the editor confirmed, null stops. */
export function publicationReviewDecision(
  pending: boolean,
  policy: TranslationReviewPolicy,
  prompt: PublicationReviewPrompt
): '' | 'publish_anyway' | null {
  if (!pending || policy === 'open') return '';
  const language = currentInterfaceLanguage();
  if (policy === 'required') {
    prompt.alert(
      translateInterfaceText(editorText, language, 'reviewRequired')
    );
    return null;
  }
  return prompt.confirm(
    translateInterfaceText(editorText, language, 'publishAnyway')
  )
    ? 'publish_anyway'
    : null;
}
