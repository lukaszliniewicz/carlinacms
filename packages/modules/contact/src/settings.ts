import {
  defineSettingsNamespace,
  readSettingsNamespace
} from '@carlinacms/core/settings';
import type { ContactOrganizationProfile, ContactSettings } from './types';

export const contactSettingsKeys = [
  'contactName',
  'contactStreet',
  'contactPostalCode',
  'contactCity',
  'contactPhoneDisplay',
  'contactPhone',
  'contactEmail',
  'contactFormHeading',
  'contactFormIntro',
  'contactNameLabel',
  'contactEmailLabel',
  'contactMessageLabel',
  'contactSubmitLabel',
  'contactRequiredLabel'
] as const satisfies readonly (keyof ContactSettings)[];

export const contactSettingsNamespace =
  defineSettingsNamespace<ContactSettings>(
    'contact.presentation',
    contactSettingsKeys
  );

export const contactSettingLimits: Readonly<
  Record<keyof ContactSettings, number>
> = Object.freeze({
  contactName: 255,
  contactStreet: 255,
  contactPostalCode: 60,
  contactCity: 180,
  contactPhoneDisplay: 120,
  contactPhone: 120,
  contactEmail: 320,
  contactFormHeading: 255,
  contactFormIntro: 1000,
  contactNameLabel: 180,
  contactEmailLabel: 180,
  contactMessageLabel: 180,
  contactSubmitLabel: 180,
  contactRequiredLabel: 180
});

export function readContactSettings(
  payload: Record<string, unknown>
): Partial<ContactSettings> {
  return readSettingsNamespace(payload, contactSettingsNamespace);
}

export function normalizeContactSettingsPatch(
  input: Record<string, unknown>
): Partial<ContactSettings> {
  return Object.fromEntries(
    Object.entries(contactSettingLimits)
      .filter(([key]) => input[key] !== undefined)
      .map(([key, limit]) => [
        key,
        String(input[key] ?? '')
          .normalize('NFC')
          .trim()
          .slice(0, limit)
      ])
  ) as Partial<ContactSettings>;
}

export function validateContactSettings(
  settings: Partial<ContactSettings>
): string | undefined {
  const email = String(settings.contactEmail ?? '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return 'Enter a valid contact email address.';
  }
  return undefined;
}

export function contactOrganizationProfile(
  settings: Partial<ContactSettings> & { siteName?: string }
): ContactOrganizationProfile {
  return {
    name: String(settings.contactName ?? ''),
    siteName: settings.siteName,
    street: String(settings.contactStreet ?? ''),
    postalCode: String(settings.contactPostalCode ?? ''),
    city: String(settings.contactCity ?? ''),
    phone: String(settings.contactPhone ?? ''),
    email: String(settings.contactEmail ?? '')
  };
}
