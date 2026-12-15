import type {
  TranslationBlockState,
  TranslationFieldState
} from '@carlinacms/core/content-types';

export function cloneTranslationBlockState(
  state?: TranslationBlockState
): TranslationBlockState {
  return Object.fromEntries(
    Object.entries(state ?? {}).map(([blockId, value]) => [
      blockId,
      { ...value }
    ])
  );
}

export function cloneTranslationFieldState(
  state?: TranslationFieldState
): TranslationFieldState {
  return Object.fromEntries(
    Object.entries(state ?? {}).map(([field, value]) => [field, { ...value }])
  ) as TranslationFieldState;
}
