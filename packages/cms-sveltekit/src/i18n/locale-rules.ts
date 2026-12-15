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

export function validatePrimaryLocaleChange(input: {
  currentPrimaryLocale: string;
  nextPrimaryLocale: string;
  nextStatus: LocaleStatus;
  localizedContentGroupsExist: boolean;
}) {
  if (input.nextStatus !== 'active')
    return 'The primary language must be active.';
  if (
    input.localizedContentGroupsExist &&
    input.nextPrimaryLocale !== input.currentPrimaryLocale
  ) {
    return 'The primary language is locked because localized content groups already exist.';
  }
  return null;
}
