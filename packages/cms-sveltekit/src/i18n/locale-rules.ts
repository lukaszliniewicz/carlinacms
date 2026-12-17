import type { LocaleStatus } from '@carlinacms/core/content-types';

export function validateLocaleStatusChange(input: {
  code: string;
  primaryLocale: string;
  status: LocaleStatus;
  activationReady: boolean;
}) {
  if (input.code === input.primaryLocale && input.status !== 'active')
    return 'The primary language cannot be disabled.';
  if (input.status === 'active' && !input.activationReady)
    return 'The language is not ready for activation.';
  return null;
}

type PrimaryLocaleChange = {
  currentPrimaryLocale: string;
  nextPrimaryLocale: string;
  nextStatus: LocaleStatus;
  localizedContentGroupsExist: boolean;
};

/** Why a primary language change is refused, with its `locales.…` code. */
export function primaryLocaleChangeRefusal(
  input: PrimaryLocaleChange
): { code: string; message: string } | null {
  if (input.nextStatus !== 'active')
    return {
      code: 'locales.primary_not_active',
      message: 'The primary language must be active.'
    };
  if (
    input.localizedContentGroupsExist &&
    input.nextPrimaryLocale !== input.currentPrimaryLocale
  ) {
    return {
      code: 'locales.primary_locked',
      message:
        'The primary language is locked because localized content groups already exist.'
    };
  }
  return null;
}

/** The refusal message alone, or null; kept for existing callers. */
export function validatePrimaryLocaleChange(input: PrimaryLocaleChange) {
  return primaryLocaleChangeRefusal(input)?.message ?? null;
}
